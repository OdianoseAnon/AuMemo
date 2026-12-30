import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultSettings } from '../../src/settings/config.js';
import {
  editDistanceRatio,
  mergeSeamText,
  mergeWindowTranscripts,
  overlapTokenCount,
  tokenEditDistance,
} from '../../src/audio/seam-dedupe.js';

// Two windows of one note share the sound at the seam, so the later transcript
// repeats the words that the shared sound carried. The merge trims the repeat
// when the seam is close enough and keeps both windows whole when it is not.

test('the token edit distance counts the words that change between two runs', () => {
  assert.equal(tokenEditDistance([], []), 0);
  assert.equal(tokenEditDistance(['one', 'two'], ['one', 'two']), 0);
  assert.equal(tokenEditDistance(['one', 'two'], ['two', 'three']), 2);
  assert.equal(tokenEditDistance(['one'], ['one', 'two', 'three']), 2);
  assert.equal(editDistanceRatio([], []), 0);
  assert.equal(editDistanceRatio(['one', 'two'], ['one', 'two']), 0);
  assert.equal(editDistanceRatio(['one', 'two'], ['three', 'four']), 1);
});

test('the overlap names the words that the shared sound can hold', () => {
  assert.equal(overlapTokenCount({ overlapMs: 0, settings: defaultSettings }), 0);
  assert.equal(overlapTokenCount({ overlapMs: 2000, settings: defaultSettings }), 5);
  assert.equal(overlapTokenCount({ overlapMs: 4000, settings: defaultSettings }), 10);
});

test('a repeated seam leaves the later window with the words that come after it', () => {
  const merged = mergeSeamText({
    previousText: 'call the bank about the mortgage tomorrow',
    nextText: 'bank about the mortgage tomorrow at noon',
    settings: defaultSettings,
  });
  assert.equal(merged.decision, 'trimmed');
  assert.equal(merged.text, 'at noon');
  assert.equal(merged.droppedWordCount, 5);
  assert.equal(merged.ratio, 0);
});

test('a seam that does not match keeps both windows whole', () => {
  const merged = mergeSeamText({
    previousText: 'call the bank about the mortgage tomorrow',
    nextText: 'something else entirely was said here',
    settings: defaultSettings,
  });
  assert.equal(merged.decision, 'keep-both');
  assert.equal(merged.text, 'something else entirely was said here');
  assert.equal(merged.droppedWordCount, 0);
  assert.equal(merged.ratio, 1);
});

test('a side with fewer words than the overlap keeps both, so no short note is lost', () => {
  const short = mergeSeamText({
    previousText: 'call the bank',
    nextText: 'call the bank again',
    settings: defaultSettings,
  });
  assert.equal(short.decision, 'keep-both');
  const silent = mergeSeamText({ previousText: 'call the bank about it', nextText: '', settings: defaultSettings });
  assert.equal(silent.text, '');
  assert.equal(silent.decision, 'keep-both');
});

test('the window merge joins the text, moves the times, and counts both kinds of seam', () => {
  const windows = [
    {
      index: 0,
      startMs: 0,
      endMs: 20000,
      transcript: {
        engineName: 'scripted-worker',
        text: 'call the bank about the mortgage tomorrow',
        segments: [
          { index: 0, text: 'call the bank', startMs: 0, endMs: 2000, confidence: 0.9, words: [{ text: 'bank', lowConfidence: false }] },
        ],
        lowConfidence: [],
      },
    },
    {
      index: 1,
      startMs: 18000,
      endMs: 38000,
      transcript: {
        engineName: 'scripted-worker',
        text: 'bank about the mortgage tomorrow at noon then the letter',
        segments: [
          { index: 0, text: 'at noon then the letter', startMs: 500, endMs: 2500, confidence: 0.7, words: [{ text: 'letter', lowConfidence: true }] },
        ],
        lowConfidence: ['letter'],
      },
    },
    { index: 2, startMs: 36000, endMs: 45000, transcript: { engineName: 'scripted-worker', text: '', segments: [] } },
  ];
  const merged = mergeWindowTranscripts({ windows, settings: defaultSettings });
  assert.equal(merged.text, 'call the bank about the mortgage tomorrow at noon then the letter');
  assert.equal(merged.segments.length, 2);
  assert.equal(merged.segments[1].startMs, 18500);
  assert.equal(merged.segments[1].endMs, 20500);
  assert.equal(merged.segments[1].index, 1);
  assert.deepEqual(merged.lowConfidence, ['letter']);
  assert.equal(merged.lowConfidenceRatio, 0.5);
  assert.equal(merged.confidenceAverage, 0.8);
  assert.equal(merged.reviewSuggested, true);
  assert.equal(merged.seam.windowCount, 3);
  assert.equal(merged.seam.trimmedCount, 1);
  assert.equal(merged.seam.keepBothCount, 0);
  assert.equal(merged.engineName, 'scripted-worker');
});

test('windows that share no words count as a kept seam', () => {
  const merged = mergeWindowTranscripts({
    windows: [
      { index: 0, startMs: 0, transcript: { engineName: 'scripted-worker', text: 'one two three four five six', segments: [] } },
      { index: 1, startMs: 18000, transcript: { engineName: 'scripted-worker', text: 'seven eight nine ten eleven', segments: [] } },
    ],
    settings: defaultSettings,
  });
  assert.equal(merged.seam.keepBothCount, 1);
  assert.equal(merged.seam.trimmedCount, 0);
  assert.equal(merged.text, 'one two three four five six seven eight nine ten eleven');
  assert.equal(merged.reviewSuggested, false);
});
