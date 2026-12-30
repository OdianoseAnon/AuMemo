import test from 'node:test';
import assert from 'node:assert/strict';
import { ingestAudio } from '../../src/audio/audio-ingest.js';
import { createScriptedEngine } from '../../src/audio/scripted-engine.js';
import { runOffloadPipeline } from '../../src/pipeline/offload-pipeline.js';
import { defaultSettings } from '../../src/settings/config.js';
import { buildWavBuffer, errandSegments, noisySegments } from '../fixtures/audio-fixtures.js';

const recordedAt = '2026-12-27T09:15:00.000Z';

function buildPipelineInput(segments) {
  const clip = ingestAudio({
    filePath: 'recordings/errand-note.wav',
    byteLength: 32044,
    recordedAt,
    buffer: buildWavBuffer(),
  }, defaultSettings);
  const engine = createScriptedEngine({ name: 'scripted', formats: ['wav'], scripts: { [clip.filePath]: segments } });
  return { clip, engine };
}

test('the offload pipeline runs every stage in order', async () => {
  const { clip, engine } = buildPipelineInput(errandSegments);
  const result = await runOffloadPipeline({ clip, engine, now: recordedAt });
  assert.deepEqual(result.stages.map((stage) => stage.stage), [
    'transcribe',
    'remove-fillers',
    'redact-text',
    'analyse-grammar',
    'extract-summary',
    'build-record',
  ]);
  assert.equal(result.fillerResult.removedCount, 2);
  assert.equal(result.record.transcript.text, result.fillerResult.text);
  assert.equal(
    result.record.transcript.text,
    'I need to call the bank about the mortgage tomorrow. The mortgage deadline is Friday.',
  );
  assert.equal(result.record.audio.durationMs, 1000);
  assert.equal(result.record.grammar.summary.total, 0);
  assert.deepEqual(result.record.transcript.lowConfidence, ['deadline']);
  assert.equal(result.record.transcript.reviewSuggested, false);
  assert.equal(result.record.habitPrompts.length, defaultSettings.habit.promptTemplates.length);
});

test('the extractive summary is drawn from the cleaned transcript', async () => {
  const { clip, engine } = buildPipelineInput(errandSegments);
  const result = await runOffloadPipeline({ clip, engine, now: recordedAt });
  assert.ok(result.record.title.toLowerCase().includes('mortgage'));
  assert.ok(result.record.preface.length > 0);
  assert.equal(result.record.preface.includes('Um'), false);
  assert.equal(result.record.titleTokens.some((token) => token.token === 'mortgage'), true);
});

test('a noisy transcript carries its grammar findings into the record', async () => {
  const { clip, engine } = buildPipelineInput(noisySegments);
  const result = await runOffloadPipeline({ clip, engine, now: recordedAt });
  const codes = result.record.grammar.findings.map((finding) => finding.code);
  assert.ok(codes.includes('repeated-word'));
  assert.ok(codes.includes('missing-terminal-punctuation'));
  assert.equal(result.record.transcript.lowConfidence.includes('parts'), true);
  assert.equal(result.record.transcript.reviewSuggested, true);
});

test('the timeline records the clip and the engine that read it', async () => {
  const { clip, engine } = buildPipelineInput(errandSegments);
  const result = await runOffloadPipeline({ clip, engine, now: recordedAt });
  assert.deepEqual(result.record.events.map((event) => event.type), ['record.created', 'record.transcribed']);
  assert.equal(result.record.events[0].details.clipId, clip.id);
  assert.equal(result.record.events[1].details.engineName, 'scripted');
  assert.equal(result.record.events[1].details.segmentCount, 2);
});
