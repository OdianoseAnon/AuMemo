import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFillerPhraseList, removeFillers, tidyAfterRemoval } from '../../src/text/filler-removal.js';
import { defaultSettings } from '../../src/settings/config.js';

test('single fillers and phrases are removed with their punctuation', () => {
  const result = removeFillers('Um, I need to call the bank tomorrow. You know, the deadline is Friday.', defaultSettings);
  assert.equal(result.text, 'I need to call the bank tomorrow. The deadline is Friday.');
  assert.equal(result.removedCount, 2);
  assert.deepEqual(result.removals.map((removal) => removal.phrase), ['um', 'you know']);
  assert.equal(result.removedWordCount, 3);
});

test('a filler word inside a sentence leaves clean spacing', () => {
  const result = removeFillers('I basically forgot the keys.', defaultSettings);
  assert.equal(result.text, 'I forgot the keys.');
  assert.deepEqual(result.removals, [{ phrase: 'basically', position: 2, original: 'basically', wordCount: 1 }]);
});

test('a clean sentence is left untouched', () => {
  const result = removeFillers('I need to call the bank.', defaultSettings);
  assert.equal(result.text, 'I need to call the bank.');
  assert.equal(result.removedCount, 0);
  assert.deepEqual(result.removals, []);
});

test('words that carry meaning stay in the sentence', () => {
  const result = removeFillers('I like tea and you know it.', defaultSettings);
  assert.deepEqual(result.removals.map((removal) => removal.phrase), ['you know']);
  assert.equal(result.text, 'I like tea and it.');
});

test('the phrase list is ordered longest first', () => {
  const list = buildFillerPhraseList(defaultSettings);
  assert.equal(list[0].split(' ').length, 2);
  assert.ok(list.indexOf('you know') < list.indexOf('um'));
  assert.equal(new Set(list).size, list.length);
});

test('tidyAfterRemoval repairs spacing, punctuation runs, and capitals', () => {
  assert.equal(tidyAfterRemoval('  ,  the  plan  ,  is  set '), 'The plan, is set');
  assert.equal(tidyAfterRemoval('the plan .,  is set.'), 'The plan. Is set.');
  assert.equal(tidyAfterRemoval('ready ?!'), 'Ready!');
});
