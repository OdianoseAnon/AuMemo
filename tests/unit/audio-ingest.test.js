import test from 'node:test';
import assert from 'node:assert/strict';
import { buildClipId, detectAudioFormat, ingestAudio, parseWavHeader } from '../../src/audio/audio-ingest.js';
import { defaultSettings } from '../../src/settings/config.js';
import { buildWavBuffer } from '../fixtures/audio-fixtures.js';

const recordedAt = '2026-12-27T09:15:00.000Z';

test('a wav header yields sample rate, channels, and duration', () => {
  const header = parseWavHeader(buildWavBuffer());
  assert.equal(header.sampleRateHz, 16000);
  assert.equal(header.channelCount, 1);
  assert.equal(header.bitsPerSample, 16);
  assert.equal(header.durationMs, 1000);
  assert.equal(header.byteRate, 32000);
});

test('a wav buffer without a signature is rejected', () => {
  assert.throws(() => parseWavHeader(Buffer.from('not a wav file at all, just text')), { code: 'audio.wav-signature-missing' });
  assert.throws(() => parseWavHeader(Buffer.alloc(4)), { code: 'audio.wav-header-too-short' });
});

test('ingestAudio builds a frozen clip descriptor from a wav file', () => {
  const clip = ingestAudio({
    filePath: 'recordings/morning-note.wav',
    byteLength: 32044,
    recordedAt,
    buffer: buildWavBuffer(),
  });
  assert.equal(clip.format, 'wav');
  assert.equal(clip.mimeType, 'audio/wav');
  assert.equal(clip.durationMs, 1000);
  assert.equal(clip.recordedAt, recordedAt);
  assert.equal(clip.id, 'morning-note-2026-12-27T09-15-00-000Z');
  assert.equal(Object.isFrozen(clip), true);
});

test('ingestAudio keeps opaque formats without reading a header', () => {
  const clip = ingestAudio({ filePath: 'recordings/walk.m4a', byteLength: 9000, recordedAt });
  assert.equal(clip.format, 'm4a');
  assert.equal(clip.durationMs, null);
  assert.equal(clip.sampleRateHz, null);
  assert.equal(clip.mimeType, 'audio/mp4');
});

test('ingestAudio rejects unknown extensions, oversized files, and silent clips', () => {
  assert.throws(() => ingestAudio({ filePath: 'recordings/note.aiff', byteLength: 1000 }), { code: 'audio.unsupported-format' });
  assert.throws(
    () => ingestAudio({ filePath: 'recordings/note.wav', byteLength: defaultSettings.audio.maxFileSizeBytes + 1, buffer: buildWavBuffer() }),
    { code: 'audio.size-too-large' },
  );
  assert.throws(
    () => ingestAudio({ filePath: 'recordings/note.wav', byteLength: 44, buffer: buildWavBuffer({ dataSizeBytes: 0 }) }),
    { code: 'audio.duration-too-short' },
  );
  assert.throws(() => ingestAudio({ filePath: '', byteLength: 1000 }), { code: 'audio.path-missing' });
  assert.throws(() => ingestAudio({ filePath: 'recordings/note.mp3', byteLength: 0 }), { code: 'audio.size-invalid' });
});

test('the format is read from the extension alone', () => {
  assert.equal(detectAudioFormat('recordings/NOTE.WAV'), 'wav');
  assert.equal(detectAudioFormat('recordings/note.ogg'), 'ogg');
  assert.throws(() => detectAudioFormat('recordings/note.txt'), { code: 'audio.unsupported-format' });
});

test('a clip id is built from the file name and the record time', () => {
  assert.equal(buildClipId('recordings/Errand Note 3.wav', recordedAt), 'errand-note-3-2026-12-27T09-15-00-000Z');
});
