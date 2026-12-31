import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEntryView, buildEntryViews, countWords, formatOffset } from '../../src/ui/entry-view.js';
import { applyCheckIn, buildDayRows, dateOf } from '../../src/ui/timeline-view.js';

function buildRecord(overrides = {}) {
  return {
    id: 'record-2026-12-28T01-44-51-784Z',
    createdAt: '2026-12-28T01:44:51.784Z',
    title: 'Bank call mortgage need',
    preface: 'I need to call the bank about the mortgage tomorrow.',
    audio: { format: 'wav', durationMs: 1000, sampleRateHz: 16000, channelCount: 1, filePath: 'var/sample-note.wav' },
    grammar: {
      findings: [
        { code: 'repeated-word', severity: 'warning', position: 26, message: 'The word plan appears twice in a row.' },
        { code: 'long-sentence', severity: 'info', position: 0, message: 'The sentence holds more words than the limit.' },
      ],
    },
    transcript: {
      text: 'The plan plan holds many moving parts. It runs on.',
      segments: [{ startMs: 0, endMs: 5200, confidence: 0.9, text: 'Uh, the plan plan holds many moving parts.' }],
      reviewSuggested: false,
    },
    ...overrides,
  };
}

test('an entry view keeps the topic line, the preface, and the cleaned lines in order', () => {
  const view = buildEntryView(buildRecord());
  assert.equal(view.title, 'Bank call mortgage need');
  assert.equal(view.preface, 'I need to call the bank about the mortgage tomorrow.');
  assert.deepEqual(view.lines.map((line) => line.text), ['The plan plan holds many moving parts.', 'It runs on.']);
  assert.equal(view.dateLabel, '2026-12-28');
  assert.equal(view.timeLabel, '01:44:51');
  assert.equal(view.wordCount, 10);
  assert.equal(view.wordsLabel, '10 words');
  assert.equal(view.emptyText, false);
});

test('an entry view names the engine that read its words in plain terms', () => {
  const local = buildEntryView(buildRecord({ diagnostics: { engineName: 'local-speech' } }));
  assert.deepEqual(local.engineStatus, {
    kind: 'local',
    label: 'Local speech engine',
    detail: 'The local speech engine read the words of this note.',
  });
  const sample = buildEntryView(buildRecord({ diagnostics: { engineName: 'scripted-worker' } }));
  assert.equal(sample.engineStatus.kind, 'sample');
  assert.equal(sample.engineStatus.label, 'Sample transcript');
  assert.match(sample.engineStatus.detail, /sample rather than your speech/);
  const fallback = buildEntryView(buildRecord({ transcript: { ...buildRecord().transcript, engineName: 'scripted-preview' } }));
  assert.equal(fallback.engineStatus.kind, 'sample');
  const unknown = buildEntryView({});
  assert.equal(unknown.engineStatus.kind, 'unknown');
  assert.equal(unknown.engineStatus.label, 'Engine not stated');
});

test('a warning finding marks its own sentence and an info finding stays in the drawer', () => {
  const view = buildEntryView(buildRecord());
  assert.equal(view.lines[0].flagged, true);
  assert.equal(view.lines[1].flagged, false);
  assert.deepEqual(view.details.findings.map((finding) => finding.severityLabel), ['Check', 'Note']);
  assert.equal(view.details.findings[0].message, 'The word plan appears twice in a row.');
});

test('an entry view offers one download link for each exported file', () => {
  const view = buildEntryView(buildRecord());
  assert.deepEqual(view.downloads.map((download) => download.label), ['Download Markdown', 'Download JSON']);
  assert.equal(view.downloads[0].href, '/api/download/record-2026-12-28T01-44-51-784Z/markdown');
  assert.equal(view.downloads[1].href, '/api/download/record-2026-12-28T01-44-51-784Z/json');
});

test('the drawer keeps the original words and the audio facts beside the cleaned lines', () => {
  const view = buildEntryView(buildRecord());
  assert.equal(view.details.rawText, 'Uh, the plan plan holds many moving parts.');
  assert.deepEqual(view.details.segments.map((segment) => segment.at), ['00:00']);
  assert.deepEqual(view.details.facts, [
    { label: 'Format', value: 'wav' },
    { label: 'Duration', value: '00:01' },
    { label: 'Sample rate', value: '16000 samples per second' },
    { label: 'Channels', value: '1 channel' },
  ]);
});

test('an empty record still reads as an entry with unknown audio facts', () => {
  const view = buildEntryView({});
  assert.equal(view.title, 'Untitled note');
  assert.equal(view.emptyText, true);
  assert.deepEqual(view.lines, []);
  assert.equal(view.wordsLabel, '0 words');
  assert.deepEqual(view.details.facts.map((fact) => fact.value), ['unknown', 'unknown', 'unknown', 'unknown']);
});

test('the entry list keeps the order the store gave it', () => {
  const records = [buildRecord({ id: 'record-two' }), buildRecord({ id: 'record-one' })];
  assert.deepEqual(buildEntryViews(records).map((entry) => entry.id), ['record-two', 'record-one']);
  assert.equal(countWords('The plan plan holds many moving parts. It runs on.'), 10);
  assert.equal(formatOffset(5200), '00:05');
  assert.equal(formatOffset(undefined), '00:00');
});

test('a day row lists the notes of that day beside the check-in', () => {
  const records = [
    buildRecord({ id: 'record-new', createdAt: '2026-12-28T01:44:51.784Z' }),
    buildRecord({ id: 'record-old', createdAt: '2026-12-27T21:10:00.000Z' }),
  ];
  const rows = buildDayRows({ records, checkIns: { '2026-12-26': { note: 'A slow day.', tags: [] } }, eventTags: ['Meal'] });
  assert.deepEqual(rows.map((row) => row.date), ['2026-12-28', '2026-12-27', '2026-12-26']);
  assert.deepEqual(rows[0].entries.map((entry) => entry.id), ['record-new']);
  assert.equal(rows[0].checkIn.note, '');
  assert.equal(rows[0].hasCheckIn, false);
  assert.equal(rows[2].hasCheckIn, true);
  assert.equal(dateOf('2026-12-28T01:44:51.784Z'), '2026-12-28');
});

test('a tag shows as pressed only when the stored check-in holds it', () => {
  const rows = buildDayRows({ checkIns: { '2026-12-28': { note: 'Long day.', tags: ['Meal'] } }, eventTags: ['Sleep', 'Meal'] });
  assert.deepEqual(rows[0].tagButtons, [{ label: 'Sleep', active: false }, { label: 'Meal', active: true }]);
  assert.equal(rows[0].hasCheckIn, true);
});

test('a typed check-in spreads into the stored map and a bad date changes nothing', () => {
  const stored = applyCheckIn({}, { date: '2026-12-28', note: 'Slept late.', tags: ['Sleep'], updatedAt: '2026-12-28T08:00:00.000Z' });
  assert.deepEqual(stored['2026-12-28'], { note: 'Slept late.', tags: ['Sleep'], updatedAt: '2026-12-28T08:00:00.000Z' });
  assert.deepEqual(applyCheckIn(stored, { date: 'yesterday', note: 'Nothing.' }), stored);
});
