import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultSettings } from '../../src/settings/config.js';
import { buildDiagnosticFacts, buildEntryDiagnostics, buildEntryView } from '../../src/ui/entry-view.js';
import { buildSampleRecord } from '../fixtures/sample-record.js';

// The page payload carries the compact diagnostics of every entry beside the
// readable parts, and the closed section shows the same numbers in plain words.

test('a record without diagnostics still reads as an entry with quiet zeros', () => {
  const record = buildSampleRecord({ settings: defaultSettings });
  const diagnostics = buildEntryDiagnostics(record);
  assert.equal(diagnostics.engineName, 'scripted');
  assert.equal(diagnostics.windowCount, null);
  assert.equal(diagnostics.fillerRemovedCount, 0);
  assert.equal(diagnostics.redactionAppliedCount, 0);
  assert.equal(diagnostics.seamTrimmedCount, 0);
  assert.equal(diagnostics.seamKeepBothCount, 0);
});

test('a windowed record carries its engine, its seam counts, and its window count on the entry', () => {
  const record = buildSampleRecord({ settings: defaultSettings });
  record.diagnostics = {
    engineName: 'scripted-worker',
    segmentCount: 2,
    fillerRemovedCount: 2,
    redactionAppliedCount: 1,
    redactionPatternIds: ['email'],
    seamTrimmedCount: 2,
    seamKeepBothCount: 1,
    windowCount: 4,
  };
  const entry = buildEntryView(record);
  assert.deepEqual(entry.diagnostics, {
    engineName: 'scripted-worker',
    segmentCount: 2,
    fillerRemovedCount: 2,
    redactionAppliedCount: 1,
    seamTrimmedCount: 2,
    seamKeepBothCount: 1,
    windowCount: 4,
  });
  assert.equal('redactionPatternIds' in entry.diagnostics, false);
  const facts = entry.details.diagnostics;
  assert.equal(facts.length, 7);
  assert.deepEqual(facts[0], { label: 'Engine', value: 'scripted-worker' });
  assert.deepEqual(facts[6], { label: 'Windows', value: '4' });
});

test('a single clip reads as one window in the facts that the drawer shows', () => {
  const facts = buildDiagnosticFacts(buildEntryDiagnostics(buildSampleRecord({ settings: defaultSettings })));
  assert.deepEqual(facts.map((fact) => fact.label), [
    'Engine',
    'Segments',
    'Fillers removed',
    'Redacted spans',
    'Seam trims',
    'Seams kept',
    'Windows',
  ]);
  assert.equal(facts.at(-1).value, 'single clip');
});
