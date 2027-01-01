import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '../shared/app-error.js';
import { defaultSettings, resolveDataPath } from '../settings/config.js';
import { buildEngineReadiness, encodeWavBytes } from '../ui/capture-view.js';
import {
  hasModelWeights,
  modelWeightsPath,
  parseRuntimeJson,
  readEnginePresence,
  resolveSpeechRuntimePath,
  runRuntimeProcess,
} from './local-speech-engine.js';

// The runtime check runs the configured speech runtime on one short probe clip
// and reports what it found: the runtime path, its version when it prints one,
// the model file, and the shape of the word list. The probe lives under the
// ignored data root and leaves no file behind, so no model weights or audio
// files belong in the tracked tree.

const probeSampleRateHz = 16000;
const probeSamples = 16000;
const versionLineLimit = 160;
const outputExtension = '.json';
const wordListFlags = ['--output-json-full', '--no-prints'];

// A runtime may print a version with a flag and may refuse that flag. One line
// is enough for the report, and a runtime that prints nothing leaves it empty.
export function summarizeVersionOutput(output) {
  if (typeof output !== 'string') return null;
  const line = output.split(/\r?\n/).map((part) => part.trim()).find(Boolean);
  return line ? line.slice(0, versionLineLimit) : null;
}

function summarizeWordList(segments) {
  const words = segments.reduce((total, segment) => total + segment.words.length, 0);
  return {
    container: 'transcription',
    segments: segments.length,
    words,
  };
}

function buildProbeWave() {
  return Buffer.from(encodeWavBytes(new Float32Array(probeSamples), probeSampleRateHz));
}

async function readRuntimeVersion({ settings, runtimePath, runner }) {
  const local = settings.transcription.local;
  try {
    const output = await runner({
      command: runtimePath,
      arguments: [...local.runtimeArguments, ...local.versionArguments],
      timeoutMs: local.timeoutMs,
      captureOutput: true,
    });
    return summarizeVersionOutput(output);
  } catch (error) {
    if (error?.code === 'transcription.runtime-failed' && error?.details?.exitCode !== undefined) {
      return null;
    }
    throw error;
  }
}

async function readWordList(outputPath) {
  let text = null;
  try {
    text = await readFile(outputPath, 'utf8');
  } catch {
    throw new AppError('transcription.runtime-output-invalid', 'The local speech runtime wrote no word list.');
  }
  return parseRuntimeJson(text);
}

export async function verifyLocalSpeechRuntime({
  settings = defaultSettings,
  runner = runRuntimeProcess,
  runtimeExists = existsSync,
  audioPath = null,
} = {}) {
  const local = settings.transcription.local;
  const runtimePath = resolveSpeechRuntimePath(settings, { exists: runtimeExists });
  if (!runtimePath) {
    throw new AppError('transcription.runtime-failed', 'The local speech runtime could not be started.', {
      runtime: local.runtime,
    });
  }
  const weightsPath = modelWeightsPath(settings);
  if (!hasModelWeights(settings)) {
    throw new AppError('transcription.weights-missing', 'The local speech engine needs its model file in the models folder.', {
      weightsPath,
    });
  }

  const version = await readRuntimeVersion({ settings, runtimePath, runner });
  const transcriptRoot = resolveDataPath(settings, local.outputFolder);
  await mkdir(transcriptRoot, { recursive: true });
  const workFolder = await mkdtemp(path.join(transcriptRoot, 'runtime-check-'));
  try {
    const probePath = audioPath ? path.resolve(audioPath) : path.join(workFolder, 'probe.wav');
    if (!audioPath) await writeFile(probePath, buildProbeWave());
    if (audioPath && !existsSync(probePath)) {
      throw new AppError('transcription.audio-missing', 'The audio file for the runtime check was not found.', { audioPath: probePath });
    }
    const outputPrefix = path.join(workFolder, 'probe');
    const outputPath = `${outputPrefix}${outputExtension}`;
    const args = [
      ...local.runtimeArguments,
      '--model', weightsPath,
      '--file', probePath,
      '--output-file', outputPrefix,
      ...wordListFlags,
    ];
    await runner({ command: runtimePath, arguments: args, timeoutMs: local.timeoutMs });
    const segments = await readWordList(outputPath);
    const presence = readEnginePresence(settings);
    return {
      ok: true,
      engine: presence,
      readiness: buildEngineReadiness(presence),
      runtime: {
        command: local.runtime,
        path: runtimePath,
        version,
      },
      model: {
        path: weightsPath,
        present: true,
      },
      wordList: summarizeWordList(segments),
    };
  } finally {
    await rm(workFolder, { recursive: true, force: true }).catch(() => {});
  }
}
