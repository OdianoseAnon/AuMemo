import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runCalorieEpic } from '../../src/meals/meal-pipeline.js';
import { createBundledNutritionSource } from '../../src/meals/nutrition-source.js';
import { fileSystemWriter } from '../../src/records/export-writer.js';
import { loadSettings } from '../../src/settings/config.js';

const loggedAt = '2026-12-27T08:15:00.000Z';

async function runDay() {
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'aumemo-food-'));
  const settings = loadSettings({ dataRoot, flags: { calorieEpic: true } });
  const source = createBundledNutritionSource({ settings });
  const result = await runCalorieEpic({
    transcripts: ['two eggs and one cup of milk', 'an apple and 80 grams of oats'],
    date: '2026-12-27',
    source,
    settings,
    now: loggedAt,
    writer: fileSystemWriter,
  });
  return { dataRoot, result };
}

test('two spoken meal lines become a downloadable food log and summary', async () => {
  const { dataRoot, result } = await runDay();
  assert.equal(result.exported.folder, path.resolve(dataRoot, 'food-logs'));
  assert.equal(result.exported.markdownPath, path.join(path.resolve(dataRoot, 'food-logs'), 'food-log-2026-12-27.md'));

  const markdown = await readFile(result.exported.markdownPath, 'utf8');
  assert.ok(markdown.startsWith('# Food log for 2026-12-27\n'));
  assert.ok(markdown.includes('egg: 2.00 piece holds 144.00 kilocalories, matched from local.'));
  assert.ok(markdown.includes('milk: 1.00 cup holds 153.60 kilocalories, matched from local.'));
  assert.ok(markdown.includes('apple: 1.00 piece holds 95.00 kilocalories, matched from local.'));
  assert.ok(markdown.includes('oat: 80.00 gram holds 311.20 kilocalories, matched from local.'));
  assert.ok(markdown.includes('Kilocalories: 703.80'));
  assert.ok(markdown.includes('No items were left unresolved.'));

  const summary = JSON.parse(await readFile(result.exported.jsonPath, 'utf8'));
  assert.equal(summary.date, '2026-12-27');
  assert.equal(summary.totals.kcalScaled, 703800);
  assert.equal(summary.totals.itemCount, 4);
  assert.deepEqual(summary.items.map((item) => item.foodToken), ['egg', 'milk', 'apple', 'oat']);
  assert.deepEqual(summary.items.map((item) => item.at), [loggedAt, loggedAt, loggedAt, loggedAt]);
});

test('the exported food log is stable when the same day is logged again', async () => {
  const first = await runDay();
  const second = await runDay();
  assert.equal(first.result.exported.markdown, second.result.exported.markdown);
  assert.equal(first.result.exported.json, second.result.exported.json);
});
