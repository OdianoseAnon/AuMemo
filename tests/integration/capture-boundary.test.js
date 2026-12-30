import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { captureEntry, nameRecording } from '../../src/ui/mock-core.js';
import { defaultSettings, loadSettings } from '../../src/settings/config.js';
import { buildWavFile } from '../fixtures/audio-fixtures.js';

// A capture writes the recording to disk before any step reads it, so a capture
// that stops keeps the sound of the note in the recordings folder and writes no
// record beside it. Each test reads its model weights from its own data root,
// so no check picks up the weights on the machine that runs it.

const recordedAt = new Date('2026-12-27T09:15:00.000Z');
const stubRuntime = fileURLToPath(new URL('../fixtures/stub-speech-runtime.js', import.meta.url));

async function withDataRoot(run) {
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'aumemo-capture-'));
  try {
    await run(loadSettings({ dataRoot, modelRoot: path.join(dataRoot, 'models') }));
  } finally {
    await rm(dataRoot, { recursive: true, force: true });
  }
}

async function placeModelWeights(settings) {
  await mkdir(settings.modelRoot, { recursive: true });
  await writeFile(path.join(settings.modelRoot, defaultSettings.transcription.local.modelFileName), 'stand in weights');
}

async function readKeptRecording(settings, fileName) {
  return readFile(path.join(settings.dataRoot, defaultSettings.recordings.folder, fileName));
}

test('two notes taken at different times take a recording name each', () => {
  const first = nameRecording({ now: recordedAt, settings: defaultSettings });
  const second = nameRecording({ now: new Date(recordedAt.getTime() + 1000), settings: defaultSettings });
  assert.equal(first, 'note-2026-12-27T09-15-00-000Z.wav');
  assert.notEqual(first, second);
});

test('a transcript below the confidence threshold keeps the recording and writes no record', async () => {
  await withDataRoot(async (settings) => {
    const bytes = buildWavFile();
    const fileName = nameRecording({ now: recordedAt, settings });
    const unclear = [{ text: 'mumble', startMs: 0, endMs: 900, confidence: 0.2, words: [] }];
    await assert.rejects(
      () => captureEntry({ bytes, settings, now: recordedAt, segments: unclear }),
      { code: 'transcription.below-threshold' },
    );
    assert.deepEqual(await readdir(path.join(settings.dataRoot, defaultSettings.recordings.folder)), [fileName]);
    assert.equal((await readKeptRecording(settings, fileName)).length, bytes.length);
    await assert.rejects(() => readdir(path.join(settings.dataRoot, defaultSettings.export.recordsFolder)), { code: 'ENOENT' });
  });
});

test('a recording shorter than the shortest note keeps the recording and writes no record', async () => {
  await withDataRoot(async (settings) => {
    const bytes = buildWavFile({ dataSizeBytes: 1600 });
    const fileName = nameRecording({ now: recordedAt, settings });
    await assert.rejects(() => captureEntry({ bytes, settings, now: recordedAt }), { code: 'audio.duration-too-short' });
    assert.deepEqual(await readdir(path.join(settings.dataRoot, defaultSettings.recordings.folder)), [fileName]);
    assert.equal((await readKeptRecording(settings, fileName)).length, bytes.length);
    await assert.rejects(() => readdir(path.join(settings.dataRoot, defaultSettings.export.recordsFolder)), { code: 'ENOENT' });
  });
});

test('the next attempt at one stamp takes the next millisecond', () => {
  const shifted = nameRecording({ now: recordedAt, settings: defaultSettings, attempt: 2 });
  assert.equal(shifted, 'note-2026-12-27T09-15-00-001Z.wav');
  const later = nameRecording({ now: new Date(recordedAt.getTime() + 1), settings: defaultSettings });
  assert.equal(later, shifted);
});

test('two notes taken in the same millisecond keep two clips and two records', async () => {
  await withDataRoot(async (settings) => {
    const bytes = buildWavFile();
    const first = await captureEntry({ bytes, settings, now: recordedAt });
    const second = await captureEntry({ bytes, settings, now: recordedAt });
    assert.equal(first.record.id, 'record-2026-12-27T09-15-00-000Z');
    assert.equal(second.record.id, 'record-2026-12-27T09-15-00-001Z');
    assert.equal(first.record.audio.filePath.endsWith('note-2026-12-27T09-15-00-000Z.wav'), true);
    assert.equal(second.record.audio.filePath.endsWith('note-2026-12-27T09-15-00-001Z.wav'), true);
    assert.deepEqual((await readdir(path.join(settings.dataRoot, 'recordings'))).sort(), [
      'note-2026-12-27T09-15-00-000Z.wav',
      'note-2026-12-27T09-15-00-001Z.wav',
    ]);
    assert.equal((await readdir(path.join(settings.dataRoot, 'records'))).length, 4);
  });
});

test('a capture that finds every name taken keeps nothing and reports the failure', async () => {
  await withDataRoot(async (settings) => {
    const tight = loadSettings({
      dataRoot: settings.dataRoot,
      modelRoot: settings.modelRoot,
      recordings: { maxNameAttempts: 2 },
    });
    const bytes = buildWavFile();
    await captureEntry({ bytes, settings: tight, now: recordedAt });
    await captureEntry({ bytes, settings: tight, now: recordedAt });
    await assert.rejects(() => captureEntry({ bytes, settings: tight, now: recordedAt }), { code: 'capture.name-taken' });
    assert.equal((await readdir(path.join(settings.dataRoot, 'recordings'))).length, 2);
  });
});

test('a capture with no model weights finishes through the scripted engine', async () => {
  await withDataRoot(async (settings) => {
    const result = await captureEntry({ bytes: buildWavFile(), settings, now: recordedAt });
    assert.equal(result.record.transcript.engineName, 'scripted-preview');
    assert.equal(
      result.record.transcript.text,
      'I need to call the bank about the mortgage tomorrow. The rate letter arrived and the deadline is Friday.',
    );
    assert.equal(result.record.events[1].details.engineName, 'scripted-preview');
  });
});

test('a capture with model weights finishes through the local speech runtime', async () => {
  await withDataRoot(async (settings) => {
    await placeModelWeights(settings);
    const local = loadSettings({
      dataRoot: settings.dataRoot,
      modelRoot: settings.modelRoot,
      transcription: { local: { runtime: process.execPath, runtimeArguments: [stubRuntime] } },
    });
    const result = await captureEntry({ bytes: buildWavFile(), settings: local, now: recordedAt });
    assert.equal(result.record.transcript.engineName, 'local-speech');
    assert.equal(result.record.transcript.text, 'I need to call the bank. The deadline is Friday.');
    assert.deepEqual(result.record.transcript.lowConfidence, ['deadline']);
    assert.equal(result.record.transcript.confidenceAverage, 0.843);
    assert.equal(result.record.transcript.segments.length, 2);
    assert.equal(result.record.events[1].details.engineName, 'local-speech');
    assert.equal(result.record.events[1].details.segmentCount, 2);
    assert.deepEqual(await readdir(path.join(settings.dataRoot, 'transcripts')), []);
  });
});

test('a capture whose local runtime cannot start keeps the recording and names it on the failure', async () => {
  await withDataRoot(async (settings) => {
    await placeModelWeights(settings);
    const broken = loadSettings({
      dataRoot: settings.dataRoot,
      modelRoot: settings.modelRoot,
      transcription: { local: { runtime: 'aumemo-runtime-that-is-not-installed' } },
    });
    const error = await captureEntry({ bytes: buildWavFile(), settings: broken, now: recordedAt })
      .catch((reason) => reason);
    assert.equal(error.code, 'transcription.runtime-failed');
    assert.equal(error.details.keptFileName, 'note-2026-12-27T09-15-00-000Z.wav');
    assert.deepEqual(await readdir(path.join(settings.dataRoot, 'recordings')), [error.details.keptFileName]);
    await assert.rejects(() => readdir(path.join(settings.dataRoot, 'records')), { code: 'ENOENT' });
  });
});
