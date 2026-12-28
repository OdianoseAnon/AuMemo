import test from 'node:test';
import assert from 'node:assert/strict';
import { createNutritionCache } from '../../src/meals/nutrition-cache.js';
import { localNutritionTable } from '../../src/meals/nutrition-table.js';
import {
  createBundledNutritionSource,
  createNutritionSource,
  mapFoodEntry,
  normaliseFoodToken,
} from '../../src/meals/nutrition-source.js';

test('the cache stores, expires, and clears values', () => {
  let clock = 0;
  const cache = createNutritionCache({ ttlMs: 1000, now: () => clock });
  cache.set('egg', { token: 'egg' });
  assert.equal(cache.has('egg'), true);
  assert.equal(cache.size(), 1);
  assert.deepEqual(cache.get('egg'), { token: 'egg' });
  clock = 1001;
  assert.equal(cache.get('egg'), null);
  assert.equal(cache.size(), 0);
  cache.set('egg', { token: 'egg' });
  assert.equal(cache.remove('egg'), true);
  cache.set('milk', { token: 'milk' });
  cache.clear();
  assert.equal(cache.size(), 0);
  assert.equal(cache.ttlMs, 1000);
});

test('food tokens are normalised before a lookup', () => {
  assert.equal(normaliseFoodToken('  Chicken   Breast '), 'chicken-breast');
  assert.equal(normaliseFoodToken('Greek Yoghurt!'), 'greek-yoghurt');
  assert.throws(() => normaliseFoodToken('   '), { code: 'nutrition.token-invalid' });
});

test('a food entry without a unit or calorie value is refused', () => {
  assert.throws(() => mapFoodEntry({ token: 'egg', kcalPerUnit: 72 }, 'egg'), { code: 'nutrition.entry-unit-missing' });
  assert.throws(() => mapFoodEntry({ token: 'egg', unit: 'piece' }, 'egg'), { code: 'nutrition.entry-kcal-missing' });
  assert.equal(mapFoodEntry(null, 'egg'), null);
  const mapped = mapFoodEntry({ token: 'rice', unit: 'gram', kcalPerUnit: '1.3' }, 'rice');
  assert.equal(mapped.kcalPerUnitScaled, 1300);
  assert.equal(mapped.label, 'rice');
});

test('the bundled table is used when no remote is configured', async () => {
  const source = createBundledNutritionSource();
  const egg = await source.lookup('egg');
  assert.equal(egg.found, true);
  assert.equal(egg.source, 'local');
  assert.equal(egg.unit, 'piece');
  assert.equal(egg.kcalPerUnitScaled, 72000);
  assert.equal(source.getStatistics().remoteCalls, 0);
  assert.equal(localNutritionTable.length > 0, true);
});

test('a lookup without a usable source reports a miss', async () => {
  const source = createNutritionSource({ localTable: localNutritionTable });
  const result = await source.lookup('dragon fruit');
  assert.deepEqual(result, { found: false, token: 'dragon-fruit', source: 'none' });
  assert.equal(source.getStatistics().misses, 1);
});
