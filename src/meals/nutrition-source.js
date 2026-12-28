import { AppError } from '../shared/app-error.js';
import { defaultSettings } from '../settings/config.js';
import { toScaled } from './exact-arithmetic.js';
import { createNutritionCache } from './nutrition-cache.js';
import { localNutritionTable } from './nutrition-table.js';

export function normaliseFoodToken(token) {
  const normalised = String(token ?? '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (normalised.length === 0) {
    throw new AppError('nutrition.token-invalid', 'A food search token needs at least one letter or digit.', { token: String(token) });
  }
  return normalised;
}

export function mapFoodEntry(entry, fallbackToken) {
  if (entry === null || entry === undefined) return null;
  if (typeof entry !== 'object') {
    throw new AppError('nutrition.entry-invalid', 'A nutrition entry must be an object.');
  }
  const token = normaliseFoodToken(entry.token ?? fallbackToken);
  if (typeof entry.unit !== 'string' || entry.unit.length === 0) {
    throw new AppError('nutrition.entry-unit-missing', `The nutrition entry ${token} has no unit.`, { token });
  }
  if (entry.kcalPerUnit === undefined || entry.kcalPerUnit === null) {
    throw new AppError('nutrition.entry-kcal-missing', `The nutrition entry ${token} has no calorie value.`, { token });
  }
  return {
    token,
    label: entry.label ?? token,
    unit: entry.unit,
    kcalPerUnitScaled: toScaled(entry.kcalPerUnit),
  };
}

export function createNutritionSource({
  remote = null,
  localTable = [],
  cache = null,
  settings = defaultSettings,
} = {}) {
  const resolvedCache = cache ?? createNutritionCache({ ttlMs: settings.nutrition.cacheTtlMs });
  const byToken = new Map(localTable.map((entry) => [normaliseFoodToken(entry.token), entry]));
  const statistics = { remoteCalls: 0, remoteHits: 0, remoteFailures: 0, cacheHits: 0, localFallbacks: 0, misses: 0 };

  const api = {
    async lookup(rawToken) {
      const token = normaliseFoodToken(rawToken);
      const cached = resolvedCache.get(token);
      if (cached) {
        statistics.cacheHits += 1;
        return { ...cached, found: true, source: 'cache' };
      }
      let remoteAttempted = false;
      if (remote !== null && typeof remote.lookup === 'function') {
        remoteAttempted = true;
        statistics.remoteCalls += 1;
        try {
          const remoteEntry = mapFoodEntry(await remote.lookup(token), token);
          if (remoteEntry) {
            resolvedCache.set(token, remoteEntry);
            statistics.remoteHits += 1;
            return { ...remoteEntry, found: true, source: 'remote' };
          }
        } catch (error) {
          statistics.remoteFailures += 1;
        }
      }
      const localEntry = byToken.get(token);
      if (localEntry) {
        const mapped = mapFoodEntry(localEntry, token);
        resolvedCache.set(token, mapped);
        if (remoteAttempted) statistics.localFallbacks += 1;
        return { ...mapped, found: true, source: 'local' };
      }
      statistics.misses += 1;
      return { found: false, token, source: 'none' };
    },
    async lookupMany(tokens) {
      const results = [];
      for (const token of tokens) results.push(await api.lookup(token));
      return results;
    },
    getStatistics() {
      return { ...statistics };
    },
    clearCache() {
      resolvedCache.clear();
    },
  };
  return api;
}

export function createBundledNutritionSource({ remote = null, cache, settings = defaultSettings } = {}) {
  return createNutritionSource({ remote, localTable: localNutritionTable, cache, settings });
}
