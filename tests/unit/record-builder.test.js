import test from 'node:test';
import assert from 'node:assert/strict';
import { addRecordEvent, buildRecord, listRecordEvents } from '../../src/records/record-builder.js';
import { buildHabitPrompts, interpolateTemplate } from '../../src/records/habit-prompts.js';
import { summariseRecord } from '../../src/records/record-markdown.js';
import { toDateOnly } from '../../src/shared/time.js';
import { defaultSettings } from '../../src/settings/config.js';
import { buildSampleRecord, sampleClip, sampleTranscript } from '../fixtures/sample-record.js';

test('a record holds audio details, events, and habit prompts', () => {
  const record = buildSampleRecord();
  assert.equal(record.id, 'record-2026-12-27T09-15-00-000Z');
  assert.equal(record.createdAt, '2026-12-27T09:15:00.000Z');
  assert.equal(record.schemaVersion, 1);
  assert.deepEqual(record.events.map((event) => event.type), ['record.created', 'record.transcribed']);
  assert.equal(record.events[0].details.clipId, 'note-1');
  assert.equal(record.habitPrompts.length, defaultSettings.habit.promptTemplates.length);
  assert.equal(record.habitPrompts[0].text, 'Did you follow up on Bank call?');
  assert.equal(record.habitPrompts[0].cadence, 'daily');
  assert.equal(record.habitPrompts[1].text, 'Read the notes about Bank call once more.');
  assert.equal(record.transcript.segments.length, 1);
  assert.equal(record.audio.sampleRateHz, 16000);
  assert.equal(listRecordEvents(record).length, 2);
});

test('a new event is appended without changing the old record', () => {
  const record = buildSampleRecord();
  const updated = addRecordEvent(record, { type: 'record.reviewed', at: '2026-12-28T08:00:00.000Z' });
  assert.equal(record.events.length, 2);
  assert.equal(updated.events.length, 3);
  assert.equal(updated.events[2].type, 'record.reviewed');
  assert.equal(updated.events[2].at, '2026-12-28T08:00:00.000Z');
  assert.throws(() => addRecordEvent(record, { type: '' }), { code: 'record.event-type-missing' });
});

test('the low confidence ratio is carried into the record', () => {
  const record = buildRecord({
    clip: sampleClip,
    transcript: sampleTranscript({ lowConfidenceRatio: 0.4, reviewSuggested: true }),
    grammar: { findings: [], summary: { total: 0, warnings: 0, info: 0 } },
    extractive: { title: 'Bank call', preface: 'I need to call the bank.' },
  });
  assert.equal(record.transcript.reviewSuggested, true);
  assert.equal(record.transcript.lowConfidenceRatio, 0.4);
});

test('template placeholders are filled and unknown ones stay', () => {
  assert.equal(interpolateTemplate('Check {title} on {date}.', { title: 'Plan', date: '2026-12-27' }), 'Check Plan on 2026-12-27.');
  assert.equal(interpolateTemplate('Keep {unknown} as is.', {}), 'Keep {unknown} as is.');
  assert.equal(toDateOnly('2026-12-27T09:15:00.000Z'), '2026-12-27');
});

test('habit prompts follow the configured templates', () => {
  const settings = {
    ...defaultSettings,
    habit: { promptTemplates: [{ id: 'weekly-check', cadence: 'weekly', template: 'Revisit {title} this week.' }] },
  };
  const prompts = buildHabitPrompts({ title: 'Bank call', createdAt: '2026-12-27T09:15:00.000Z' }, settings);
  assert.deepEqual(prompts.map((prompt) => prompt.text), ['Revisit Bank call this week.']);
  assert.equal(prompts[0].source, 'record');
});

test('the record summary counts words, findings, and prompts', () => {
  const summary = summariseRecord(buildSampleRecord());
  assert.equal(summary.title, 'Bank call');
  assert.equal(summary.wordCount, 6);
  assert.equal(summary.findingCount, 0);
  assert.equal(summary.habitPromptCount, 2);
  assert.equal(summary.eventCount, 2);
});
