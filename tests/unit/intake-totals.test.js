import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { buildDailyReport, computeItemCalories } from '../../src/meals/intake-totals.js';
import { buildFoodLogFilePaths, renderFoodLogJson, renderFoodLogMarkdown, writeFoodLogExport } from '../../src/meals/food-log-export.js';
import { toScaled } from '../../src/meals/exact-arithmetic.js';
import { loadSettings } from '../../src/settings/config.js';
import { buildSampleReport } from '../fixtures/sample-record.js';

test('a quantity converts into the table unit before the calorie product', () => {
  const food = { found: true, token: 'milk', unit: 'millilitre', kcalPerUnitScaled: 640 };
  const { kcalScaled, amountInTableUnit } = computeItemCalories({ amountScaled: toScaled(1), unit: 'cup', foodEntry: food });
  assert.equal(amountInTableUnit, toScaled(240));
  assert.equal(kcalScaled, 153600);
});

test('a missing unit falls back to the table unit', () => {
  const food = { found: true, token: 'egg', unit: 'piece', kcalPerUnitScaled: 72000 };
  const { kcalScaled } = computeItemCalories({ amountScaled: toScaled(2), unit: null, foodEntry: food });
  assert.equal(kcalScaled, 144000);
});

test('a mismatched unit is refused before any arithmetic happens', () => {
  const food = { found: true, token: 'chicken-breast', unit: 'gram', kcalPerUnitScaled: 1650 };
  assert.throws(() => computeItemCalories({ amountScaled: toScaled(1), unit: 'cup', foodEntry: food }), { code: 'units.dimension-mismatch' });
});

test('a daily report totals the items exactly and lists the unknowns', () => {
  const report = buildDailyReport({
    date: '2026-12-27',
    items: [
      { at: '2026-12-27T08:15:00.000Z', label: 'egg', foodToken: 'egg', quantityScaled: toScaled(2), unit: 'piece', kcalScaled: 144000, source: 'local' },
      { at: '2026-12-27T08:15:00.000Z', label: 'milk', foodToken: 'milk', quantityScaled: toScaled(1), unit: 'cup', kcalScaled: 153600, source: 'cache' },
    ],
    unknown: [{ label: 'dragon fruit', reason: 'unknown-food' }],
  });
  assert.equal(report.totals.kcalScaled, 297600);
  assert.equal(report.totals.kcal, 297.6);
  assert.equal(report.totals.itemCount, 2);
  assert.equal(report.totals.unknownCount, 1);
  assert.equal(report.items[0].quantity, 2);
  assert.equal(report.items[1].source, 'cache');
  assert.deepEqual(report.unknown, [{ label: 'dragon fruit', reason: 'unknown-food' }]);
});

test('an empty day totals zero without failing', () => {
  const report = buildDailyReport({ date: '2026-12-27' });
  assert.equal(report.totals.kcalScaled, 0);
  assert.equal(report.totals.itemCount, 0);
});

test('the markdown log lists items, unknowns, and the daily total', () => {
  const markdown = renderFoodLogMarkdown(buildSampleReport());
  assert.ok(markdown.startsWith('# Food log for 2026-12-27\n'));
  assert.ok(markdown.includes('egg: 2.00 piece holds 144.00 kilocalories, matched from local.'));
  assert.ok(markdown.includes('milk: 1.00 cup holds 153.60 kilocalories, matched from cache.'));
  assert.ok(markdown.includes('dragon fruit: unknown-food'));
  assert.ok(markdown.includes('Kilocalories: 297.60'));
  assert.ok(markdown.includes('Items: 2'));
});

test('an empty log says so in plain words', () => {
  const markdown = renderFoodLogMarkdown(buildDailyReport({ date: '2026-12-27' }));
  assert.ok(markdown.includes('No items were logged.'));
  assert.ok(markdown.includes('No items were left unresolved.'));
  assert.ok(markdown.includes('Kilocalories: 0.00'));
});

test('the json log round trips the report and sorts its keys', () => {
  const report = buildSampleReport();
  const json = renderFoodLogJson(report);
  const parsed = JSON.parse(json);
  assert.deepEqual(parsed.totals, report.totals);
  const keys = Object.keys(parsed);
  assert.deepEqual(keys, [...keys].sort());
});

test('food log paths follow the configured folder and date', () => {
  const settings = loadSettings({ dataRoot: 'var' });
  const paths = buildFoodLogFilePaths(buildSampleReport(), settings);
  assert.equal(paths.folder, path.resolve('var', 'food-logs'));
  assert.equal(paths.markdownPath, path.join(path.resolve('var', 'food-logs'), 'food-log-2026-12-27.md'));
  assert.equal(paths.jsonPath, path.join(path.resolve('var', 'food-logs'), 'food-log-2026-12-27.json'));
});

test('writeFoodLogExport hands both files to the supplied writer', async () => {
  const writes = [];
  const writer = {
    async ensureFolder(folder) {
      writes.push({ kind: 'folder', folder });
    },
    async writeTextFile(filePath, text) {
      writes.push({ kind: 'file', filePath, length: text.length });
    },
  };
  const exported = await writeFoodLogExport(buildSampleReport(), { writer });
  assert.equal(writes.length, 3);
  assert.equal(writes[0].kind, 'folder');
  assert.equal(writes[1].filePath, exported.markdownPath);
  assert.ok(exported.bytes.json > 0);
});
