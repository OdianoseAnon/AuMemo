export function createNutritionCache({ ttlMs = 300000, now = () => Date.now() } = {}) {
  const entries = new Map();

  function read(token) {
    const entry = entries.get(token);
    if (!entry) return null;
    if (now() - entry.storedAt > ttlMs) {
      entries.delete(token);
      return null;
    }
    return entry.value;
  }

  return Object.freeze({
    get: read,
    set(token, value) {
      entries.set(token, { value, storedAt: now() });
      return value;
    },
    has(token) {
      return read(token) !== null;
    },
    remove(token) {
      return entries.delete(token);
    },
    clear() {
      entries.clear();
    },
    size() {
      return entries.size;
    },
    ttlMs,
  });
}
