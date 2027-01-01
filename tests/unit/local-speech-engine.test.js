import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ingestAudio } from '../../src/audio/audio-ingest.js';
import {
  createLocalSpeechEngine,
  hasModelWeights,
  hasSpeechRuntime,
  modelWeightsPath,
  parseRuntimeJson,
  readEnginePresence,
  resolveSpeechRuntimePath,
  segmentsFromRuntime,
  tokensToWords,
} from '../../src/audio/local-speech-engine.js';
import { transcribeClip } from '../../src/audio/transcription-adapter.js';
import { loadSettings } from '../../src/settings/config.js';
import { AppError } from '../../src/shared/app-error.js';
import { buildWavBuffer } from '../fixtures/audio-fixtures.js';
import { buildRuntimeTranscript } from '../fixtures/speech-fixtures.js';

const clip = () => ingestAudio({
  filePath: 'recordings/note.wav',
  byteLength: 32044,
  recordedAt: '2026-12-27T09:15:00.000Z',
  buffer: buildWavBuffer(),
});

async function withDataRoot(run) {
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'aumemo-speech-'));
  try {
    await run(loadSettings({ dataRoot, modelRoot: path.join(dataRoot, 'models') }));
  } finally {
    await rm(dataRoot, { recursive: true, force: true });
  }
}

test('a runtime word list turns into timestamped words with their confidence', () => {
  const segments = parseRuntimeJson(JSON.stringify(buildRuntimeTranscript()));
  assert.equal(segments.length, 2);
  assert.deepEqual(segments[0], {
    text: ' Um, I need to call the bank.',
    startMs: 0,
    endMs: 2400,
    confidence: 0.886,
    words: [
      { text: 'Um,', confidence: 0.85 },
      { text: 'I', confidence: 0.95 },
      { text: 'need', confidence: 0.9 },
      { text: 'to', confidence: 0.95 },
      { text: 'call', confidence: 0.9 },
      { text: 'the', confidence: 0.95 },
      { text: 'bank.', confidence: 0.7 },
    ],
  });
  assert.equal(segments[1].confidence, 0.8);
  assert.equal(segments[1].startMs, 2400);
  assert.equal(segments[1].endMs, 4000);
  assert.equal(segments[0].words.some((word) => word.text.includes('_BEG_')), false);
  assert.equal(segments[1].words.some((word) => word.text.includes('_TT_')), false);
});

test('a runtime answer without a word list fails with a named error', () => {
  assert.throws(() => segmentsFromRuntime({}), { code: 'transcription.runtime-output-invalid' });
  assert.throws(() => parseRuntimeJson('not json'), { code: 'transcription.runtime-output-invalid' });
  assert.deepEqual(tokensToWords([{ text: ' one', p: 0.9 }, { text: 's', p: 0.6 }]), [
    { text: 'ones', confidence: 0.75 },
  ]);
});

test('the local engine reports missing weights before it calls the runtime', async () => {
  await withDataRoot(async (settings) => {
    let calls = 0;
    const engine = createLocalSpeechEngine({
      settings,
      weightsExist: () => false,
      runner: async () => { calls += 1; },
    });
    assert.equal(engine.name, 'local-speech');
    assert.equal(engine.supportsFormat('wav'), true);
    assert.equal(engine.supportsFormat('mp3'), false);
    await assert.rejects(() => transcribeClip(clip(), engine, settings), {
      code: 'transcription.weights-missing',
      message: /model file in the models folder/,
    });
    assert.equal(calls, 0);
  });
});

test('a model file in the model folder turns the local engine on', async () => {
  await withDataRoot(async (settings) => {
    assert.equal(hasModelWeights(settings), false);
    assert.equal(modelWeightsPath(settings), path.resolve(settings.modelRoot, 'ggml-base.en.bin'));
    await mkdir(settings.modelRoot, { recursive: true });
    await writeFile(modelWeightsPath(settings), 'stand in weights');
    assert.equal(hasModelWeights(settings), true);
  });
});

test('the speech runtime check finds a runtime on the path and reports both engine pieces together', async () => {
  await withDataRoot(async (settings) => {
    const runtimeName = process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli';
    const runtimeFolder = path.join(settings.dataRoot, 'runtime-bin');
    await mkdir(runtimeFolder, { recursive: true });
    await writeFile(path.join(runtimeFolder, runtimeName), 'stand in runtime');
    const environment = { PATH: runtimeFolder, PATHEXT: '.EXE;.CMD;.BAT;.COM' };
    assert.equal(hasSpeechRuntime(settings, { environment }), true);
    const runtimePath = path.join(runtimeFolder, runtimeName);
    const resolvedRuntime = path.join(runtimeFolder, process.platform === 'win32' ? 'whisper-cli.EXE' : 'whisper-cli');
    assert.equal(resolveSpeechRuntimePath(settings, { environment }), resolvedRuntime);
    const emptyEnvironment = { PATH: path.join(settings.dataRoot, 'empty-bin') };
    assert.equal(hasSpeechRuntime(settings, { environment: emptyEnvironment }), false);
    assert.equal(resolveSpeechRuntimePath(settings, { environment: emptyEnvironment }), null);
    const withRuntime = {
      ...settings,
      transcription: {
        ...settings.transcription,
        local: { ...settings.transcription.local, runtime: runtimePath },
      },
    };
    assert.deepEqual(readEnginePresence(withRuntime), {
      name: 'local-speech',
      modelWeightsPresent: false,
      runtimePresent: true,
    });
    await mkdir(settings.modelRoot, { recursive: true });
    await writeFile(modelWeightsPath(settings), 'stand in weights');
    const ready = {
      ...settings,
      transcription: {
        ...settings.transcription,
        local: { ...settings.transcription.local, runtime: process.execPath },
      },
    };
    assert.deepEqual(readEnginePresence(ready), {
      name: 'local-speech',
      modelWeightsPresent: true,
      runtimePresent: true,
    });
    const missingRuntime = {
      ...settings,
      transcription: {
        ...settings.transcription,
        local: { ...settings.transcription.local, runtime: path.join(settings.dataRoot, 'missing-runtime') },
      },
    };
    assert.deepEqual(readEnginePresence(missingRuntime), {
      name: 'local-speech',
      modelWeightsPresent: true,
      runtimePresent: false,
    });
  });
});

test('the local engine hands its runtime the model file and the clip, and reads the written word list', async () => {
  await withDataRoot(async (settings) => {
    const calls = [];
    const engine = createLocalSpeechEngine({
      settings,
      weightsExist: () => true,
      runner: async ({ command, arguments: args }) => {
        calls.push({ command, args });
        const prefix = args[args.indexOf('--output-file') + 1];
        await writeFile(`${prefix}.json`, JSON.stringify(buildRuntimeTranscript()));
      },
    });
    const transcript = await transcribeClip(clip(), engine, settings);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].command, 'whisper-cli');
    const args = calls[0].args;
    assert.equal(args[args.indexOf('--model') + 1], modelWeightsPath(settings));
    assert.equal(args[args.indexOf('--file') + 1], clip().filePath);
    assert.equal(args.includes('--output-json-full'), true);
    assert.equal(args.includes('--no-prints'), true);
    assert.equal(transcript.engineName, 'local-speech');
    assert.equal(transcript.text, 'Um, I need to call the bank. The deadline is Friday.');
    assert.equal(transcript.segments.length, 2);
    assert.deepEqual(transcript.lowConfidence, ['deadline']);
    assert.equal(transcript.confidenceAverage, 0.843);
    assert.equal(transcript.reviewSuggested, false);
    assert.deepEqual(await readdir(path.join(settings.dataRoot, 'transcripts')), []);
    assert.equal(existsSync(path.join(settings.dataRoot, 'transcripts', `${clip().id}.json`)), false);
  });
});

test('a runtime that writes no word list fails with a named error', async () => {
  await withDataRoot(async (settings) => {
    const engine = createLocalSpeechEngine({ settings, weightsExist: () => true, runner: async () => true });
    await assert.rejects(() => transcribeClip(clip(), engine, settings), { code: 'transcription.runtime-output-invalid' });
  });
});

test('a runtime call that fails keeps its own error code', async () => {
  await withDataRoot(async (settings) => {
    const runner = async () => {
      throw new AppError('transcription.runtime-failed', 'The local speech runtime could not be started.');
    };
    const engine = createLocalSpeechEngine({ settings, weightsExist: () => true, runner });
    await assert.rejects(() => transcribeClip(clip(), engine, settings), { code: 'transcription.runtime-failed' });
  });
});
