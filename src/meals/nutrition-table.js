export const localNutritionTable = Object.freeze([
  { token: 'egg', label: 'egg', unit: 'piece', kcalPerUnit: 72 },
  { token: 'rice', label: 'cooked rice', unit: 'gram', kcalPerUnit: '1.3' },
  { token: 'chicken-breast', label: 'chicken breast', unit: 'gram', kcalPerUnit: '1.65' },
  { token: 'milk', label: 'milk', unit: 'millilitre', kcalPerUnit: '0.64' },
  { token: 'bread', label: 'bread', unit: 'slice', kcalPerUnit: 80 },
  { token: 'banana', label: 'banana', unit: 'piece', kcalPerUnit: 105 },
  { token: 'apple', label: 'apple', unit: 'piece', kcalPerUnit: 95 },
  { token: 'oat', label: 'rolled oats', unit: 'gram', kcalPerUnit: '3.89' },
  { token: 'carrot', label: 'carrot', unit: 'gram', kcalPerUnit: '0.41' },
  { token: 'yoghurt', label: 'plain yoghurt', unit: 'gram', kcalPerUnit: '0.61' },
  { token: 'olive-oil', label: 'olive oil', unit: 'millilitre', kcalPerUnit: '8.1' },
  { token: 'potato', label: 'potato', unit: 'gram', kcalPerUnit: '0.87' },
]);

export function findLocalNutritionEntry(token, table = localNutritionTable) {
  return table.find((entry) => entry.token === token) ?? null;
}
