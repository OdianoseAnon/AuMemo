import { AppError } from '../shared/app-error.js';
import { roundHalfUpDivide } from './exact-arithmetic.js';

export const unitScale = 10000;

export const unitTable = Object.freeze({
  milligram: { dimension: 'mass', factor: 10 },
  gram: { dimension: 'mass', factor: 10000 },
  kilogram: { dimension: 'mass', factor: 10000000 },
  ounce: { dimension: 'mass', factor: 283495 },
  pound: { dimension: 'mass', factor: 4535920 },
  millilitre: { dimension: 'volume', factor: 10000 },
  litre: { dimension: 'volume', factor: 10000000 },
  teaspoon: { dimension: 'volume', factor: 50000 },
  tablespoon: { dimension: 'volume', factor: 150000 },
  cup: { dimension: 'volume', factor: 2400000 },
  piece: { dimension: 'count', factor: 10000 },
  slice: { dimension: 'count', factor: 10000 },
  portion: { dimension: 'count', factor: 10000 },
  serving: { dimension: 'count', factor: 10000 },
});

export const unitAliases = Object.freeze({
  milligram: 'milligram', milligrams: 'milligram',
  gram: 'gram', grams: 'gram',
  kilogram: 'kilogram', kilograms: 'kilogram', kilo: 'kilogram', kilos: 'kilogram',
  ounce: 'ounce', ounces: 'ounce',
  pound: 'pound', pounds: 'pound',
  millilitre: 'millilitre', millilitres: 'millilitre', milliliter: 'millilitre', milliliters: 'millilitre',
  litre: 'litre', litres: 'litre', liter: 'litre', liters: 'litre',
  teaspoon: 'teaspoon', teaspoons: 'teaspoon',
  tablespoon: 'tablespoon', tablespoons: 'tablespoon',
  cup: 'cup', cups: 'cup',
  piece: 'piece', pieces: 'piece',
  slice: 'slice', slices: 'slice',
  portion: 'portion', portions: 'portion',
  serving: 'serving', servings: 'serving',
});

export function describeUnit(unit) {
  const spec = unitTable[unit];
  if (!spec) {
    throw new AppError('units.unknown-unit', `The unit ${unit} is not in the conversion table.`, { unit });
  }
  return spec;
}

export function resolveUnitWord(word) {
  return unitAliases[String(word ?? '').toLowerCase()] ?? null;
}

export function convertAmount(amountScaled, fromUnit, toUnit) {
  if (!Number.isSafeInteger(amountScaled)) {
    throw new AppError('units.amount-invalid', 'A converted amount must be a whole scaled number.', { amountScaled: String(amountScaled) });
  }
  const from = describeUnit(fromUnit);
  const to = describeUnit(toUnit);
  if (from.dimension !== to.dimension) {
    throw new AppError('units.dimension-mismatch', `The unit ${fromUnit} cannot be converted to ${toUnit}.`, { fromUnit, toUnit });
  }
  if (fromUnit === toUnit) return amountScaled;
  return roundHalfUpDivide(BigInt(amountScaled) * BigInt(from.factor), BigInt(to.factor));
}

export function describeConversion(fromUnit, toUnit) {
  const from = describeUnit(fromUnit);
  const to = describeUnit(toUnit);
  if (from.dimension !== to.dimension) {
    throw new AppError('units.dimension-mismatch', `The unit ${fromUnit} cannot be converted to ${toUnit}.`, { fromUnit, toUnit });
  }
  const factor = roundHalfUpDivide(BigInt(from.factor) * BigInt(unitScale), BigInt(to.factor));
  return { fromUnit, toUnit, dimension: from.dimension, factor: factor / unitScale };
}
