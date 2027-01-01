import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { verifyLocalSpeechRuntime } from '../../src/audio/local-speech-verification.js';
import { defaultSettings, loadSettings } from '../../src/settings/config.js';

const execFileAsync = promisify(execFile);
const scriptPath = fileURLToPath(new URL('../../scripts/verify-local-speech.js', import.meta.url));
const stubRuntime = fileURLToPath(new URL('../fixtures/stub-speech-runtime.js', import.meta.url));

async function withVerificationRoot(run) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aumemo-verify-stack-'));
  const dataRoot = path.join(root, 'data');
  const modelRoot = path.join(root, 'models');
  const settingsFor = (runtimeArguments = [], runtime = process.execPath) => loadSettings({
    dataRoot,
    modelRoot,
    transcription: { local: { runtime, runtimeArguments: [stubRuntime, ...runtimeArguments] } },
  });
  try {
    await run({ root, dataRoot, modelRoot, settingsFor });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function placeModelWeights(modelRoot) {
  await mkdir(modelRoot, { recursive: true });
  await writeFile(
    path.join(modelRoot, defaultSettings.transcription.local.modelFileName),
    'stand in weights',
  );
}

test('the speech runtime check stops when the configured runtime is missing', async () => {
  await withVerificationRoot(async ({ dataRoot, modelRoot, settingsFor }) => {
    await placeModelWeights(modelRoot);
    const missingRuntime = path.join(dataRoot, 'missing-runtime');
    await assert.rejects(
      () => verifyLocalSpeechRuntime({ settings: settingsFor([], missingRuntime) }),
      {
        code: 'transcription.runtime-failed',
        details: { runtime: missingRuntime },
      },
    );
  });
});

test('the speech runtime check stops when the model file is missing', async () => {
  await withVerificationRoot(async ({ modelRoot, settingsFor }) => {
    await assert.rejects(
      () => verifyLocalSpeechRuntime({ settings: settingsFor() }),
      {
        code: 'transcription.weights-missing',
        message: /model file in the models folder/,
        details: { weightsPath: path.join(modelRoot, 'ggml-base.en.bin') },
      },
    );
  });
});

test('the speech runtime check succeeds with a stand in runtime and leaves no probe behind', async () => {
  await withVerificationRoot(async ({ dataRoot, modelRoot, settingsFor }) => {
    await placeModelWeights(modelRoot);
    const settings = settingsFor();
    const result = await verifyLocalSpeechRuntime({ settings });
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
      version: 'whisper-cli stand in 1.0.0',
    });
    assert.deepEqual(result.model, {
      path: path.join(modelRoot, 'ggml-base.en.bin'),
      present: true,
    });
    assert.deepEqual(result.wordList, {
      container: 'transcription',
      segments: 2,
      words: 11,
    });
    assert.deepEqual(await readdir(path.join(dataRoot, 'transcripts')), []);
  });
});

test('the speech runtime check reports malformed word lists from the stand in runtime', async () => {
  for (const flag of ['--stub-malformed-json', '--stub-invalid-word-list']) {
    await withVerificationRoot(async ({ dataRoot, modelRoot, settingsFor }) => {
      await placeModelWeights(modelRoot);
      await assert.rejects(
        () => verifyLocalSpeechRuntime({ settings: settingsFor([flag]) }),
        {
          code: 'transcription.runtime-output-invalid',
          message: /word list/,
        },
      );
      assert.deepEqual(await readdir(path.join(dataRoot, 'transcripts')), []);
    });
  }
});

test('the verify speech command prints one failure answer and exits with code one', async () => {
  await withVerificationRoot(async ({ root }) => {
    let failure = null;
    try {
      await execFileAsync(process.execPath, [scriptPath], {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, PATH: '', Path: '' },
      });
    } catch (error) {
      failure = error;
    }
    assert.equal(failure?.code, 1);
    const answer = JSON.parse(failure.stdout);
    assert.equal(answer.ok, false);
    assert.equal(answer.code, 'transcription.runtime-failed');
    assert.match(answer.sentence, /could not be started/);
  });
});
