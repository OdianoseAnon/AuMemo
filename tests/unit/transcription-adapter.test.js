import test from 'node:test';
import assert from 'node:assert/strict';
import { ingestAudio } from '../../src/audio/audio-ingest.js';
import { createScriptedEngine } from '../../src/audio/scripted-engine.js';
import {
  assertEngineContract,
  createEngineRegistry,
  normaliseTranscript,
  transcribeClip,
} from '../../src/audio/transcription-adapter.js';
import { defaultSettings } from '../../src/settings/config.js';
import { buildWavBuffer } from '../fixtures/audio-fixtures.js';

const segments = [
  {
    text: 'I need to call the bank.',
    startMs: 0,
    endMs: 1800,
    confidence: 0.91,
    words: [
      { text: 'I', confidence: 0.95 },
      { text: 'bank', confidence: 0.4 },
    ],
  },
  { text: 'A whisper.', startMs: 1800, endMs: 2400, confidence: 0.2, words: [] },
];

function buildClip() {
  return ingestAudio({
    filePath: 'recordings/note.wav',
    byteLength: 32044,
    recordedAt: '2026-12-27T09:15:00.000Z',
    buffer: buildWavBuffer(),
  });
}

test('normaliseTranscript drops weak segments and marks weak words', () => {
  const transcript = normaliseTranscript({ segments }, defaultSettings);
  assert.equal(transcript.segments.length, 1);
  assert.equal(transcript.text, 'I need to call the bank.');
  assert.deepEqual(transcript.lowConfidence, ['bank']);
  assert.equal(transcript.lowConfidenceRatio, 0.5);
  assert.equal(transcript.reviewSuggested, true);
  assert.equal(transcript.confidenceAverage, 0.91);
});

test('normaliseTranscript rejects empty and fully weak results', () => {
  assert.throws(() => normaliseTranscript({ segments: [] }, defaultSettings), { code: 'transcription.empty-result' });
  assert.throws(
    () => normaliseTranscript({ segments: [{ text: 'no', confidence: 0.1 }] }, defaultSettings),
    { code: 'transcription.below-threshold' },
  );
});

test('an engine must honour the contract before it is registered', () => {
  const registry = createEngineRegistry();
  assert.throws(
    () => registry.register({ name: '', supportsFormat: () => true, transcribe: async () => ({}) }),
    { code: 'transcription.engine-name-missing' },
  );
  assert.throws(
    () => registry.register({ name: 'half', supportsFormat: () => true }),
    { code: 'transcription.engine-transcribe-missing' },
  );
  assert.throws(() => assertEngineContract(null), { code: 'transcription.engine-invalid' });
  const engine = createScriptedEngine({ name: 'scripted', formats: ['wav'], scripts: { 'recordings/note.wav': segments } });
  registry.register(engine);
  assert.deepEqual(registry.list(), ['scripted']);
  assert.equal(registry.resolve('scripted'), engine);
  assert.equal(registry.has('scripted'), true);
  assert.throws(() => registry.resolve('whisper'), { code: 'transcription.engine-unknown' });
});

test('transcribeClip runs a registered engine against a clip', async () => {
  const clip = buildClip();
  const engine = createScriptedEngine({ name: 'scripted', formats: ['wav'], scripts: { [clip.filePath]: segments } });
  const transcript = await transcribeClip(clip, engine, defaultSettings);
  assert.equal(transcript.engineName, 'scripted');
  assert.equal(transcript.clipId, clip.id);
  assert.equal(transcript.text, 'I need to call the bank.');
});

test('transcribeClip rejects a format the engine cannot read', async () => {
  const clip = buildClip();
  const engine = createScriptedEngine({ name: 'wav-only', formats: ['mp3'], scripts: {} });
  await assert.rejects(() => transcribeClip(clip, engine, defaultSettings), { code: 'transcription.format-unsupported' });
});

test('a scripted engine reports a missing script', async () => {
  const clip = buildClip();
  const engine = createScriptedEngine({ name: 'scripted', formats: ['wav'], scripts: {} });
  await assert.rejects(() => transcribeClip(clip, engine, defaultSettings), { code: 'transcription.script-missing' });
});
