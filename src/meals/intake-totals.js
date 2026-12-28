import { fromScaled, multiplyScaled, sumScaled } from './exact-arithmetic.js';
import { convertAmount } from './unit-conversion.js';

export function computeItemCalories({ amountScaled, unit = null, foodEntry }) {
  const sourceUnit = unit ?? foodEntry.unit;
  const amountInTableUnit = convertAmount(amountScaled, sourceUnit, foodEntry.unit);
  const kcalScaled = multiplyScaled(amountInTableUnit, foodEntry.kcalPerUnitScaled);
  return { amountInTableUnit, kcalScaled };
}

export function buildDailyReport({ date, items = [], unknown = [] }) {
  const totalScaled = sumScaled(items.map((item) => item.kcalScaled));
  return {
    date,
    items: items.map((item) => ({
      at: item.at ?? null,
      label: item.label,
      foodToken: item.foodToken,
      quantityScaled: item.quantityScaled,
      quantity: fromScaled(item.quantityScaled),
      unit: item.unit,
      kcalScaled: item.kcalScaled,
      kcal: fromScaled(item.kcalScaled),
      source: item.source,
    })),
    unknown: unknown.map((entry) => ({ label: entry.label, reason: entry.reason })),
    totals: {
      kcalScaled: totalScaled,
      kcal: fromScaled(totalScaled),
      itemCount: items.length,
      unknownCount: unknown.length,
    },
  };
}
