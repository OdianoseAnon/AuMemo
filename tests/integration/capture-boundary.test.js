import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { captureEntry, nameRecording } from '../../src/ui/mock-core.js';
import { defaultSettings, loadSettings } from '../../src/settings/config.js';
import { buildWavFile } from '../fixtures/audio-fixtures.js';

// A capture writes the recording to disk before any step reads it, so a capture
// that stops keeps the sound of the note in the recordings folder and writes no
// record beside it.

const recordedAt = new Date('2026-12-27T09:15:00.000Z');

async function withDataRoot(run) {
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'aumemo-capture-'));
  try {
    await run(loadSettings({ dataRoot }));
  } finally {
    await rm(dataRoot, { recursive: true, force: true });
  }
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
