import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ingestAudio } from '../../src/audio/audio-ingest.js';
import { createScriptedEngine } from '../../src/audio/scripted-engine.js';
import { runOffloadToExport } from '../../src/pipeline/offload-pipeline.js';
import { loadSettings } from '../../src/settings/config.js';
import { buildWavBuffer, errandSegments } from '../fixtures/audio-fixtures.js';

const recordedAt = '2026-12-27T09:15:00.000Z';

test('a recorded note travels from audio to exported markdown and json', async () => {
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'aumemo-e2e-'));
  const settings = loadSettings({ dataRoot });
  const clip = ingestAudio(
    { filePath: 'recordings/errand-note.wav', byteLength: 32044, recordedAt, buffer: buildWavBuffer() },
    settings,
  );
  const engine = createScriptedEngine({ name: 'scripted', formats: ['wav'], scripts: { [clip.filePath]: errandSegments } });
  const result = await runOffloadToExport({ clip, engine, settings, now: recordedAt });

  assert.equal(result.exported.folder, path.resolve(dataRoot, 'records'));
  const markdown = await readFile(result.exported.markdownPath, 'utf8');
  assert.ok(markdown.startsWith(`# ${result.record.title}\n`));
  assert.ok(markdown.includes('I need to call the bank about the mortgage tomorrow. The mortgage deadline is Friday.'));
  assert.ok(markdown.includes('## Habit prompts'));
  assert.ok(markdown.includes('## Timeline'));
  assert.ok(markdown.includes('record.transcribed'));

  const json = JSON.parse(await readFile(result.exported.jsonPath, 'utf8'));
  assert.equal(json.id, result.record.id);
  assert.equal(json.events.length, 2);
  assert.deepEqual(json.transcript.lowConfidence, ['deadline']);
  assert.equal(json.habitPrompts[0].text, `Did you follow up on ${result.record.title}?`);
  assert.equal(json.audio.filePath, 'recordings/errand-note.wav');
  assert.equal(json.transcript.reviewSuggested, false);
});

test('the exported record keeps the same bytes the writer reported', async () => {
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'aumemo-e2e-bytes-'));
  const settings = loadSettings({ dataRoot });
  const clip = ingestAudio(
    { filePath: 'recordings/errand-note.wav', byteLength: 32044, recordedAt, buffer: buildWavBuffer() },
    settings,
  );
  const engine = createScriptedEngine({ name: 'scripted', formats: ['wav'], scripts: { [clip.filePath]: errandSegments } });
  const result = await runOffloadToExport({ clip, engine, settings, now: recordedAt });
  const markdown = await readFile(result.exported.markdownPath);
  const json = await readFile(result.exported.jsonPath);
  assert.equal(markdown.length, result.exported.bytes.markdown);
  assert.equal(json.length, result.exported.bytes.json);
  assert.equal(JSON.parse(json.toString('utf8')).title, result.record.title);
});
