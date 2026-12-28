import test from 'node:test';
import assert from 'node:assert/strict';
import { normaliseMealTranscript, parseQuantity, singulariseWord, splitMealPhrases } from '../../src/meals/meal-tokens.js';

test('number words, digits, and fractions become scaled amounts', () => {
  assert.deepEqual(parseQuantity(['two', 'eggs']), { amountScaled: 2000, consumed: 1 });
  assert.deepEqual(parseQuantity(['150', 'grams', 'of', 'rice']), { amountScaled: 150000, consumed: 1 });
  assert.deepEqual(parseQuantity(['one', 'and', 'a', 'half', 'cups']), { amountScaled: 1500, consumed: 4 });
  assert.deepEqual(parseQuantity(['half', 'a', 'cup']), { amountScaled: 500, consumed: 1 });
  assert.deepEqual(parseQuantity(['a', 'hundred', 'grams']), { amountScaled: 100000, consumed: 2 });
  assert.deepEqual(parseQuantity(['1.25', 'litres']), { amountScaled: 1250, consumed: 1 });
  assert.equal(parseQuantity(['banana']), null);
});

test('a spoken meal line becomes food search tokens', () => {
  const result = normaliseMealTranscript('two eggs and one cup of milk with 150 grams of chicken breast');
  assert.deepEqual(result.searchTokens, ['egg', 'milk', 'chicken-breast']);
  assert.deepEqual(result.phrases.map((phrase) => phrase.foodToken), ['egg', 'milk', 'chicken-breast']);
  assert.deepEqual(result.phrases[0].quantity, { amountScaled: 2000, unit: null });
  assert.deepEqual(result.phrases[1].quantity, { amountScaled: 1000, unit: 'cup' });
  assert.deepEqual(result.phrases[2].quantity, { amountScaled: 150000, unit: 'gram' });
  assert.equal(result.phrases[2].foodLabel, 'chicken breast');
});

test('articles, fractions, and plurals normalise to the same token', () => {
  const result = normaliseMealTranscript('a banana, a quarter cup of oats, and three slices of bread.');
  assert.deepEqual(result.searchTokens, ['banana', 'oat', 'bread']);
  assert.equal(result.phrases[1].quantity.amountScaled, 250);
  assert.equal(result.phrases[1].quantity.unit, 'cup');
  assert.equal(result.phrases[2].quantity.unit, 'slice');
  assert.equal(result.phrases[2].quantity.amountScaled, 3000);
});

test('repeated foods keep one search token but keep every phrase', () => {
  const result = normaliseMealTranscript('one egg and two eggs');
  assert.deepEqual(result.searchTokens, ['egg']);
  assert.deepEqual(result.phrases.map((phrase) => phrase.quantity.amountScaled), [1000, 2000]);
});

test('a line with no food words is reported as skipped', () => {
  const result = normaliseMealTranscript('two hundred grams of');
  assert.deepEqual(result.phrases, []);
  assert.deepEqual(result.skipped, ['two hundred grams of']);
  assert.deepEqual(result.searchTokens, []);
});

test('separators and plurals are handled by small helpers', () => {
  assert.deepEqual(splitMealPhrases('one apple, plus two eggs; with milk'), ['one apple', 'two eggs', 'milk']);
  assert.deepEqual(splitMealPhrases('  '), []);
  assert.equal(singulariseWord('berries'), 'berry');
  assert.equal(singulariseWord('peaches'), 'peach');
  assert.equal(singulariseWord('glass'), 'glass');
  assert.equal(singulariseWord('oats'), 'oat');
});
