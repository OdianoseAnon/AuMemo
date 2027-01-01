import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '../shared/app-error.js';
import { defaultSettings, resolveDataPath, resolveModelPath } from '../settings/config.js';
import { assertEngineContract } from './transcription-adapter.js';

// The local speech engine runs a speech runtime on the machine and reads the
// word list that the runtime writes for the clip. The runtime name, its model
// file, and its time limit come from the settings, so this file holds no path
// of its own. The capture path picks this engine while the model file sits in
// the ignored models folder and the scripted engine otherwise.

const outputExtension = '.json';
const wordListFlags = ['--output-json-full', '--no-prints'];
const specialTokenPattern = /^\[_.*\]$/;

// A model file in the ignored models folder turns the local engine on.
export function modelWeightsPath(settings = defaultSettings) {
  return resolveModelPath(settings, settings.transcription.local.modelFileName);
}

export function hasModelWeights(settings = defaultSettings) {
  return existsSync(modelWeightsPath(settings));
}

function runtimeFileNames(command, { environment, platform }) {
  if (platform !== 'win32' || path.extname(command) !== '') return [command];
  const extensions = String(environment.PATHEXT ?? '.EXE;.CMD;.BAT;.COM')
    .split(';')
    .filter(Boolean)
    .map((extension) => (extension.startsWith('.') ? extension : `.${extension}`));
  return [command, ...extensions.map((extension) => `${command}${extension}`)];
}

// The local speech engine also needs its runtime on the path. The check reads
// the configured command and the environment each time, so a page load sees a
// runtime that was just installed or removed and no second setting names it.
export function resolveSpeechRuntimePath(settings = defaultSettings, {
  environment = process.env,
  platform = process.platform,
  exists = existsSync,
} = {}) {
  const command = typeof settings?.transcription?.local?.runtime === 'string'
    ? settings.transcription.local.runtime.trim()
    : '';
  if (command.length === 0) return null;
  const explicit = command.includes('/') || command.includes('\\') || path.isAbsolute(command);
  const separator = platform === 'win32' ? ';' : ':';
  const pathValue = environment.PATH ?? environment.Path ?? '';
  const folders = explicit ? [''] : String(pathValue).split(separator).filter(Boolean);
  const names = runtimeFileNames(command, { environment, platform });
  for (const folder of folders) {
    for (const name of names) {
      const candidate = folder ? path.join(folder, name) : name;
      if (exists(candidate)) return candidate;
    }
  }
  return null;
}

export function hasSpeechRuntime(settings = defaultSettings, options = {}) {
  return resolveSpeechRuntimePath(settings, options) !== null;
}

// Both the worker health answer and the page payload carry this one value, so
// the page names the same state that the worker reports.
export function readEnginePresence(settings = defaultSettings) {
  return Object.freeze({
    name: settings.transcription.local.name,
    modelWeightsPresent: hasModelWeights(settings),
    runtimePresent: hasSpeechRuntime(settings),
  });
}

// Run the speech runtime once and wait for it to stop. A runtime that cannot
// start, stops with a failing code, or runs past its time limit fails with a
// named error, so the capture path can answer with one plain sentence.
export function runRuntimeProcess({ command, arguments: args = [], timeoutMs, captureOutput = false }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      windowsHide: true,
      stdio: captureOutput ? ['ignore', 'pipe', 'pipe'] : 'ignore',
    });
    let output = '';
    let timer = null;
    let settled = false;
    const appendOutput = (chunk) => {
      if (output.length >= 4096) return;
      output += String(chunk).slice(0, 4096 - output.length);
    };
    if (captureOutput) {
      child.stdout?.on('data', appendOutput);
      child.stderr?.on('data', appendOutput);
    }
    const finish = (error) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (error) reject(error);
      else resolve(captureOutput ? output.trim() : true);
    };
    timer = setTimeout(() => {
      child.kill();
      finish(new AppError('transcription.runtime-timeout', 'The local speech runtime ran past its time limit.'));
    }, timeoutMs);
    child.once('error', () => {
      finish(new AppError('transcription.runtime-failed', 'The local speech runtime could not be started.'));
    });
    child.once('close', (code) => {
      if (code === 0) finish(null);
      else finish(new AppError('transcription.runtime-failed', 'The local speech runtime stopped before it wrote a word list.', { exitCode: code }));
    });
  });
}

function average(values) {
  if (values.length === 0) return 0;
  const total = values.reduce((sum, value) => sum + value, 0);
  return Math.round((total / values.length) * 1000) / 1000;
}

function isSpecialToken(text) {
  return specialTokenPattern.test(text.trim());
}

// A runtime writes one token per piece, and a piece that starts with a space
// opens a new word. The chance of the tokens that build a word gives it its
// confidence. A special token, such as a time mark, carries no word.
export function tokensToWords(tokens) {
  const words = [];
  for (const token of Array.isArray(tokens) ? tokens : []) {
    const text = typeof token?.text === 'string' ? token.text : '';
    if (text.length === 0 || isSpecialToken(text)) continue;
    const probability = Number.isFinite(token.p) ? token.p : 0;
    if (words.length === 0 || /^\s/.test(text)) {
      words.push({ text, probabilities: [probability] });
    } else {
      const word = words[words.length - 1];
      word.text += text;
      word.probabilities.push(probability);
    }
  }
  return words.map((word) => ({ text: word.text.trim(), confidence: average(word.probabilities) }));
}

// Turn a runtime word list into the segments that the adapter reads. A list
// without segments fails with a named error, so a broken runtime answer never
// reaches the pipeline as an empty transcript.
export function segmentsFromRuntime(document) {
  const entries = document?.transcription;
  if (!Array.isArray(entries)) {
    throw new AppError('transcription.runtime-output-invalid', 'The local speech runtime wrote no word list.');
  }
  return entries.map((entry) => {
    const words = tokensToWords(entry?.tokens);
    const text = typeof entry?.text === 'string' ? entry.text : words.map((word) => word.text).join(' ');
    return {
      text,
      startMs: Number.isFinite(entry?.offsets?.from) ? entry.offsets.from : 0,
      endMs: Number.isFinite(entry?.offsets?.to) ? entry.offsets.to : 0,
      confidence: average(words.map((word) => word.confidence)),
      words,
    };
  });
}

export function parseRuntimeJson(text) {
  let document = null;
  try {
    document = JSON.parse(text);
  } catch {
    throw new AppError('transcription.runtime-output-invalid', 'The local speech runtime wrote a word list that is not JSON.');
  }
  return segmentsFromRuntime(document);
}

async function readRuntimeWords(outputPath) {
  let text = null;
  try {
    text = await readFile(outputPath, 'utf8');
  } catch {
    throw new AppError('transcription.runtime-output-invalid', 'The local speech runtime wrote no word list.');
  }
  return parseRuntimeJson(text);
}

// The engine reads its runtime, its model file, and its time limit from the
// settings. A machine with no model file answers with a named error that names
// the models folder, and a test can replace the runtime call and the file
// check, so no test needs a speech model on the machine.
export function createLocalSpeechEngine({ settings = defaultSettings, runner = runRuntimeProcess, weightsExist = existsSync } = {}) {
  const local = settings.transcription.local;
  const engine = {
    name: local.name,
    supportsFormat(format) {
      return local.formats.includes(format);
    },
    async transcribe(clip) {
      const weightsPath = modelWeightsPath(settings);
      if (!weightsExist(weightsPath)) {
        throw new AppError('transcription.weights-missing', 'The local speech engine needs its model file in the models folder.', { weightsPath });
      }
      const outputPrefix = resolveDataPath(settings, local.outputFolder, clip.id);
      const outputPath = `${outputPrefix}${outputExtension}`;
      const args = [...local.runtimeArguments, '--model', weightsPath, '--file', clip.filePath, '--output-file', outputPrefix, ...wordListFlags];
      await mkdir(path.dirname(outputPrefix), { recursive: true });
      try {
        await runner({ command: local.runtime, arguments: args, timeoutMs: local.timeoutMs });
        return { segments: await readRuntimeWords(outputPath) };
      } finally {
        await rm(outputPath, { force: true }).catch(() => {});
      }
    },
  };
  assertEngineContract(engine);
  return engine;
}
