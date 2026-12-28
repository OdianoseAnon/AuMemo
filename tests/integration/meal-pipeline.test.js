import test from 'node:test';
import assert from 'node:assert/strict';
import { logMealFromTranscript, runCalorieEpic } from '../../src/meals/meal-pipeline.js';
import { createBundledNutritionSource } from '../../src/meals/nutrition-source.js';
import { loadSettings } from '../../src/settings/config.js';

const flagged = loadSettings({ flags: { calorieEpic: true } });
const loggedAt = '2026-12-27T08:15:00.000Z';

test('the epic refuses to run while the flag is off', async () => {
  const source = createBundledNutritionSource();
  await assert.rejects(
    () => runCalorieEpic({ transcripts: ['two eggs'], date: '2026-12-27', source }),
    { code: 'flags.disabled' },
  );
  await assert.rejects(
    () => logMealFromTranscript({ transcript: 'two eggs', source }),
    { code: 'flags.disabled' },
  );
});

test('a meal line without a nutrition source is refused', async () => {
  await assert.rejects(
    () => logMealFromTranscript({ transcript: 'two eggs', settings: flagged }),
    { code: 'nutrition.source-missing' },
  );
});

test('a spoken meal line is logged with exact per-item calories', async () => {
  const source = createBundledNutritionSource({ settings: flagged });
  const result = await logMealFromTranscript({
    transcript: 'two eggs and one cup of milk with 150 grams of chicken breast',
    source,
    settings: flagged,
    at: loggedAt,
  });
  assert.equal(result.items.length, 3);
  assert.deepEqual(result.searchTokens, ['egg', 'milk', 'chicken-breast']);
  assert.equal(result.items[0].kcalScaled, 144000);
  assert.equal(result.items[1].kcalScaled, 153600);
  assert.equal(result.items[2].kcalScaled, 247500);
  assert.equal(result.items.every((item) => item.source === 'local'), true);
  assert.equal(result.items.every((item) => item.at === loggedAt), true);
  assert.deepEqual(result.unknown, []);
});

test('an unknown food and a mismatched unit are reported, not dropped', async () => {
  const source = createBundledNutritionSource({ settings: flagged });
  const result = await logMealFromTranscript({
    transcript: 'a cup of chicken breast and one dragon fruit',
    source,
    settings: flagged,
    at: loggedAt,
  });
  assert.deepEqual(result.items, []);
  assert.deepEqual(result.unknown, [
    { label: 'chicken breast', reason: 'unit-mismatch' },
    { label: 'dragon fruit', reason: 'unknown-food' },
  ]);
});

test('a day of meals rolls up into one exact report', async () => {
  const source = createBundledNutritionSource({ settings: flagged });
  const result = await runCalorieEpic({
    transcripts: ['two eggs and one cup of milk', 'an apple and 80 grams of oats'],
    date: '2026-12-27',
    source,
    settings: flagged,
    now: loggedAt,
  });
  assert.equal(result.report.totals.kcalScaled, 703800);
  assert.equal(result.report.totals.kcal, 703.8);
  assert.equal(result.report.totals.itemCount, 4);
  assert.equal(result.report.totals.unknownCount, 0);
  assert.deepEqual(result.report.items.map((item) => item.foodToken), ['egg', 'milk', 'apple', 'oat']);
  assert.equal(result.meals.length, 2);
  assert.equal(result.exported, null);
});

test('the nutrition cache is shared across the meals of one run', async () => {
  const source = createBundledNutritionSource({ settings: flagged });
  await runCalorieEpic({
    transcripts: ['two eggs', 'one egg'],
    date: '2026-12-27',
    source,
    settings: flagged,
    now: loggedAt,
  });
  const statistics = source.getStatistics();
  assert.equal(statistics.misses, 0);
  assert.equal(statistics.cacheHits, 1);
  assert.equal(statistics.localFallbacks, 0);
});
