import test from 'node:test';
import assert from 'node:assert/strict';
import { createNutritionCache } from '../../src/meals/nutrition-cache.js';
import { createNutritionSource, normaliseFoodToken } from '../../src/meals/nutrition-source.js';
import { localNutritionTable } from '../../src/meals/nutrition-table.js';

function createFakeRemote(entries, { fail = false } = {}) {
  const calls = [];
  return {
    calls,
    async lookup(token) {
      calls.push(token);
      if (fail) throw new Error('the nutrition service is unreachable');
      return entries[token] ?? null;
    },
  };
}

test('a remote hit is cached and served from the cache on the next call', async () => {
  const remote = createFakeRemote({
    'greek-yoghurt': { token: 'greek-yoghurt', label: 'greek yoghurt', unit: 'gram', kcalPerUnit: '0.73' },
  });
  const source = createNutritionSource({ remote, localTable: localNutritionTable });
  const first = await source.lookup('Greek Yoghurt');
  assert.equal(first.source, 'remote');
  assert.equal(first.kcalPerUnitScaled, 730);
  const second = await source.lookup('greek-yoghurt');
  assert.equal(second.source, 'cache');
  assert.equal(second.kcalPerUnitScaled, 730);
  assert.equal(remote.calls.length, 1);
  const statistics = source.getStatistics();
  assert.equal(statistics.remoteCalls, 1);
  assert.equal(statistics.remoteHits, 1);
  assert.equal(statistics.cacheHits, 1);
});

test('an unreachable remote falls back to the bundled table', async () => {
  const remote = createFakeRemote({}, { fail: true });
  const source = createNutritionSource({ remote, localTable: localNutritionTable });
  const result = await source.lookup('egg');
  assert.equal(result.found, true);
  assert.equal(result.source, 'local');
  assert.equal(result.unit, 'piece');
  assert.equal(source.getStatistics().remoteFailures, 1);
  assert.equal(source.getStatistics().localFallbacks, 1);
  assert.equal(source.getStatistics().misses, 0);
});

test('a remote miss falls back without counting a failure', async () => {
  const remote = createFakeRemote({});
  const source = createNutritionSource({ remote, localTable: localNutritionTable });
  const result = await source.lookup('chicken breast');
  assert.equal(result.source, 'local');
  assert.equal(result.kcalPerUnitScaled, 1650);
  assert.equal(source.getStatistics().remoteFailures, 0);
  assert.equal(source.getStatistics().localFallbacks, 1);
});

test('an unknown food is reported without throwing', async () => {
  const source = createNutritionSource({ remote: null, localTable: localNutritionTable });
  const result = await source.lookup('dragon fruit');
  assert.deepEqual(result, { found: false, token: 'dragon-fruit', source: 'none' });
  assert.equal(source.getStatistics().misses, 1);
});

test('a cached answer outlives its ttl only until it expires', async () => {
  let clock = 0;
  const remote = createFakeRemote({ quinoa: { token: 'quinoa', label: 'quinoa', unit: 'gram', kcalPerUnit: '1.2' } });
  const cache = createNutritionCache({ ttlMs: 1000, now: () => clock });
  const source = createNutritionSource({ remote, localTable: localNutritionTable, cache });
  await source.lookup('quinoa');
  clock = 900;
  const fresh = await source.lookup('quinoa');
  assert.equal(fresh.source, 'cache');
  clock = 1500;
  const stale = await source.lookup('quinoa');
  assert.equal(stale.source, 'remote');
  assert.equal(remote.calls.length, 2);
});

test('a batch lookup keeps order and normalises every token', async () => {
  const source = createNutritionSource({ remote: null, localTable: localNutritionTable });
  const results = await source.lookupMany(['Egg', 'milk', 'dragon fruit']);
  assert.deepEqual(results.map((result) => result.token), ['egg', 'milk', 'dragon-fruit']);
  assert.deepEqual(results.map((result) => result.found), [true, true, false]);
  assert.throws(() => normaliseFoodToken('   '), { code: 'nutrition.token-invalid' });
});

test('a malformed remote entry does not poison the cache', async () => {
  const remote = createFakeRemote({ egg: { token: 'egg' } });
  const source = createNutritionSource({ remote, localTable: localNutritionTable });
  const result = await source.lookup('egg');
  assert.equal(result.source, 'local');
  assert.equal(source.getStatistics().remoteFailures, 1);
  const statisticsBefore = source.getStatistics().remoteCalls;
  const cached = await source.lookup('egg');
  assert.equal(cached.source, 'cache');
  assert.equal(source.getStatistics().remoteCalls, statisticsBefore);
});
