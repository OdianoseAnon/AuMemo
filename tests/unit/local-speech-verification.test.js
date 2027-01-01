import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { modelWeightsPath } from '../../src/audio/local-speech-engine.js';
import {
  summarizeVersionOutput,
  verifyLocalSpeechRuntime,
} from '../../src/audio/local-speech-verification.js';
import { loadSettings } from '../../src/settings/config.js';
import { AppError } from '../../src/shared/app-error.js';
import { buildRuntimeTranscript } from '../fixtures/speech-fixtures.js';

async function withVerificationRoot(run) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aumemo-verify-'));
  const settings = loadSettings({
    dataRoot: path.join(root, 'data'),
    modelRoot: path.join(root, 'models'),
    transcription: { local: { runtime: process.execPath } },
  });
  try {
    await run(settings);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function placeModelWeights(settings) {
  await mkdir(settings.modelRoot, { recursive: true });
  await writeFile(modelWeightsPath(settings), 'stand in weights');
}

function runtimeWith(settings, runtime) {
  return {
    ...settings,
    transcription: {
      ...settings.transcription,
      local: { ...settings.transcription.local, runtime },
    },
  };
}

test('a runtime version takes its first printed line and malformed summaries stay empty', () => {
  assert.equal(summarizeVersionOutput('\n  whisper-cli 1.2.3  \nmore text'), 'whisper-cli 1.2.3');
  assert.equal(summarizeVersionOutput('   \n'), null);
  assert.equal(summarizeVersionOutput(null), null);
});

test('the runtime check reports a missing runtime before it reads the model file', async () => {
  await withVerificationRoot(async (settings) => {
    await placeModelWeights(settings);
    let calls = 0;
    const missing = runtimeWith(settings, path.join(settings.dataRoot, 'missing-runtime'));
    await assert.rejects(
      () => verifyLocalSpeechRuntime({
        settings: missing,
        runner: async () => { calls += 1; },
      }),
      {
        code: 'transcription.runtime-failed',
        message: /could not be started/,
        details: { runtime: missing.transcription.local.runtime },
      },
    );
    assert.equal(calls, 0);
  });
});

test('the runtime check reports a missing model file before it starts the runtime', async () => {
  await withVerificationRoot(async (settings) => {
    let calls = 0;
    await assert.rejects(
      () => verifyLocalSpeechRuntime({
        settings,
        runner: async () => { calls += 1; },
      }),
      {
        code: 'transcription.weights-missing',
        message: /model file in the models folder/,
        details: { weightsPath: modelWeightsPath(settings) },
      },
    );
    assert.equal(calls, 0);
  });
});

test('the runtime check reports the runtime path, version, model path, and word list shape', async () => {
  await withVerificationRoot(async (settings) => {
    await placeModelWeights(settings);
    const calls = [];
    const runner = async ({ command, arguments: args, captureOutput }) => {
      if (captureOutput) return 'whisper-cli test 2.0\nsecond line\n';
      calls.push({ command, args });
      assert.equal(args[args.indexOf('--model') + 1], modelWeightsPath(settings));
      const clip = args[args.indexOf('--file') + 1];
      const wave = await readFile(clip);
      assert.equal(wave.subarray(0, 4).toString('ascii'), 'RIFF');
      const prefix = args[args.indexOf('--output-file') + 1];
      await writeFile(`${prefix}.json`, JSON.stringify(buildRuntimeTranscript()));
      return true;
    };
    const result = await verifyLocalSpeechRuntime({ settings, runner });
    assert.equal(result.ok, true);
    assert.deepEqual(result.engine, {
      name: 'local-speech',
      modelWeightsPresent: true,
      runtimePresent: true,
    });
    assert.equal(result.readiness.kind, 'ready');
    assert.equal(result.readiness.label, 'Local speech engine ready');
    assert.deepEqual(result.runtime, {
      command: process.execPath,
      path: process.execPath,
      version: 'whisper-cli test 2.0',
    });
    assert.deepEqual(result.model, {
      path: modelWeightsPath(settings),
      present: true,
    });
    assert.deepEqual(result.wordList, {
      container: 'transcription',
      segments: 2,
      words: 11,
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].command, process.execPath);
    assert.equal(calls[0].args.includes('--output-json-full'), true);
    assert.equal(calls[0].args.includes('--no-prints'), true);
    assert.deepEqual(await readdir(path.join(settings.dataRoot, 'transcripts')), []);
  });
});

test('the runtime check keeps a passing word list when the runtime has no version flag', async () => {
  await withVerificationRoot(async (settings) => {
    await placeModelWeights(settings);
    const runner = async ({ arguments: args, captureOutput }) => {
      if (captureOutput) {
        throw new AppError('transcription.runtime-failed', 'The local speech runtime stopped before it wrote a word list.', { exitCode: 2 });
      }
      const prefix = args[args.indexOf('--output-file') + 1];
      await writeFile(`${prefix}.json`, JSON.stringify(buildRuntimeTranscript()));
      return true;
    };
    const result = await verifyLocalSpeechRuntime({ settings, runner });
    assert.equal(result.ok, true);
    assert.equal(result.runtime.version, null);
    assert.equal(result.wordList.segments, 2);
  });
});

test('the runtime check reports a malformed word list and keeps a timeout error', async () => {
  await withVerificationRoot(async (settings) => {
    await placeModelWeights(settings);
    for (const text of ['not json', JSON.stringify({ transcription: null })]) {
      const runner = async ({ arguments: args, captureOutput }) => {
        if (captureOutput) return 'whisper-cli test 2.0';
        const prefix = args[args.indexOf('--output-file') + 1];
        await writeFile(`${prefix}.json`, text);
        return true;
      };
      await assert.rejects(
        () => verifyLocalSpeechRuntime({ settings, runner }),
        { code: 'transcription.runtime-output-invalid' },
      );
    }
    const timeoutRunner = async ({ captureOutput }) => {
      if (captureOutput) return 'whisper-cli test 2.0';
      throw new AppError('transcription.runtime-timeout', 'The local speech runtime ran past its time limit.');
    };
    await assert.rejects(
      () => verifyLocalSpeechRuntime({ settings, runner: timeoutRunner }),
      { code: 'transcription.runtime-timeout' },
    );
    assert.deepEqual(await readdir(path.join(settings.dataRoot, 'transcripts')), []);
  });
});
