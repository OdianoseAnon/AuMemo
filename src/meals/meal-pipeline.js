import { AppError, isAppError } from '../shared/app-error.js';
import { toIsoTime } from '../shared/time.js';
import { defaultSettings } from '../settings/config.js';
import { requireFeature } from '../settings/feature-flags.js';
import { buildDailyReport, computeItemCalories } from './intake-totals.js';
import { normaliseMealTranscript } from './meal-tokens.js';
import { writeFoodLogExport } from './food-log-export.js';

function assertNutritionSource(source) {
  if (source === null || source === undefined || typeof source.lookup !== 'function') {
    throw new AppError('nutrition.source-missing', 'A nutrition source with a lookup function is required.');
  }
  return true;
}

export async function logMealFromTranscript({ transcript, source, settings = defaultSettings, at = new Date() }) {
  requireFeature(settings, 'calorieEpic');
  assertNutritionSource(source);
  const normalised = normaliseMealTranscript(transcript);
  const items = [];
  const unknown = [];
  for (const phrase of normalised.phrases) {
    const food = await source.lookup(phrase.foodToken);
    if (!food.found) {
      unknown.push({ label: phrase.foodLabel, reason: 'unknown-food' });
      continue;
    }
    try {
      const { kcalScaled } = computeItemCalories({
        amountScaled: phrase.quantity.amountScaled,
        unit: phrase.quantity.unit,
        foodEntry: food,
      });
      items.push({
        at: toIsoTime(at),
        label: phrase.foodLabel,
        foodToken: phrase.foodToken,
        quantityScaled: phrase.quantity.amountScaled,
        unit: phrase.quantity.unit ?? food.unit,
        kcalScaled,
        source: food.source,
      });
    } catch (error) {
      if (!isAppError(error, 'units.dimension-mismatch')) throw error;
      unknown.push({ label: phrase.foodLabel, reason: 'unit-mismatch' });
    }
  }
  return { at: toIsoTime(at), items, unknown, searchTokens: normalised.searchTokens };
}

export async function runCalorieEpic({ transcripts = [], date, source, settings = defaultSettings, now = new Date(), writer = null }) {
  requireFeature(settings, 'calorieEpic');
  assertNutritionSource(source);
  const meals = [];
  for (const transcript of transcripts) {
    meals.push(await logMealFromTranscript({ transcript, source, settings, at: now }));
  }
  const report = buildDailyReport({
    date,
    items: meals.flatMap((meal) => meal.items),
    unknown: meals.flatMap((meal) => meal.unknown),
  });
  const exported = writer === null ? null : await writeFoodLogExport(report, { settings, writer });
  return { date, meals, report, exported };
}
