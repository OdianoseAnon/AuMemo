import { loadSettings } from '../src/settings/config.js';
import { createBundledNutritionSource } from '../src/meals/nutrition-source.js';
import { runCalorieEpic } from '../src/meals/meal-pipeline.js';
import { fileSystemWriter } from '../src/records/export-writer.js';
import { toDateOnly } from '../src/shared/time.js';

const dataRoot = process.argv[2];
const settings = loadSettings({
  dataRoot: dataRoot ?? 'var',
  flags: { calorieEpic: true },
});
const source = createBundledNutritionSource({ settings });

const result = await runCalorieEpic({
  transcripts: [
    'two eggs and one cup of milk and 150 grams of chicken breast',
    'an apple and 80 grams of oats',
  ],
  date: toDateOnly(new Date()),
  source,
  settings,
  writer: fileSystemWriter,
});

process.stdout.write(`${JSON.stringify({
  date: result.date,
  items: result.report.items.map((item) => ({ label: item.label, kcal: item.kcal, source: item.source })),
  totalKcal: result.report.totals.kcal,
  unknown: result.report.unknown,
  markdownPath: result.exported.markdownPath,
  jsonPath: result.exported.jsonPath,
}, null, 2)}\n`);
