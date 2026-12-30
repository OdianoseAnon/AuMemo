// The vault is the source of truth for the sound of a note. The page keeps the
// whole recording in one store that belongs to the browser, so the clip outlives
// a failed upload, a closed worker, and a reload of the page. The store is
// IndexedDB when the browser offers it, the browser storage when the database
// cannot open, and memory as the last resort. Nothing leaves the vault until the
// person presses a delete control.

const clipStatuses = Object.freeze({ pending: 'pending', done: 'done' });

function normaliseBytes(source) {
  if (source instanceof Uint8Array) return source;
  if (source instanceof ArrayBuffer) return new Uint8Array(source);
  if (ArrayBuffer.isView(source)) return new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
  return new Uint8Array(source ?? []);
}

export function buildClipRecord({ digest, bytes, recordedAt, byteLength = null }) {
  const stored = normaliseBytes(bytes);
  return {
    digest,
    recordedAt,
    byteLength: byteLength ?? stored.length,
    durationMs: null,
    windowCount: null,
    status: clipStatuses.pending,
    recordId: null,
    keptFileName: null,
    reason: null,
    attempts: 0,
    updatedAt: recordedAt,
    bytes: stored,
  };
}

// A summary is everything a list row reads, and it never carries the sound.
export function clipSummary(record) {
  return Object.freeze({
    digest: record.digest,
    recordedAt: record.recordedAt ?? '',
    byteLength: record.byteLength ?? record.bytes?.length ?? 0,
    durationMs: record.durationMs ?? null,
    windowCount: record.windowCount ?? null,
    status: record.status ?? clipStatuses.pending,
    recordId: record.recordId ?? null,
    keptFileName: record.keptFileName ?? null,
    reason: record.reason ?? null,
    attempts: record.attempts ?? 0,
    updatedAt: record.updatedAt ?? record.recordedAt ?? '',
  });
}

function sortSummaries(summaries) {
  return [...summaries].sort((left, right) => String(right.recordedAt).localeCompare(String(left.recordedAt))
    || right.digest.localeCompare(left.digest));
}

function encodeBase64(bytes) {
  let binary = '';
  const step = 32768;
  for (let offset = 0; offset < bytes.length; offset += step) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + step));
  }
  return globalThis.btoa(binary);
}

function decodeBase64(text) {
  const binary = globalThis.atob(String(text ?? ''));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function openIndexedDatabase({ vault, indexedDb }) {
  if (!indexedDb || typeof indexedDb.open !== 'function') return Promise.resolve(null);
  return new Promise((resolve) => {
    let request;
    try {
      request = indexedDb.open(vault.databaseName, 1);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(vault.storeName)) {
        database.createObjectStore(vault.storeName, { keyPath: 'digest' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

function createIndexedBackend(database, storeName) {
  const run = (mode, action) => new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, mode);
    let value;
    const request = action(transaction.objectStore(storeName));
    request.onsuccess = () => {
      value = request.result;
    };
    request.onerror = () => reject(request.error);
    transaction.oncomplete = () => resolve(value);
    transaction.onabort = () => reject(transaction.error ?? new Error('The vault transaction stopped.'));
  });
  return {
    kind: 'indexeddb',
    async readAll() {
      const rows = await run('readonly', (store) => store.getAll());
      return rows ?? [];
    },
    async write(record) {
      await run('readwrite', (store) => store.put(record));
    },
    async remove(digest) {
      await run('readwrite', (store) => store.delete(digest));
    },
  };
}

function createStorageBackend({ storage, prefix }) {
  const readEntries = () => {
    const records = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (!key || !key.startsWith(`${prefix}:`)) continue;
      try {
        const stored = JSON.parse(storage.getItem(key));
        records.push({ ...stored, bytes: decodeBase64(stored.base64) });
      } catch {
        // A half written entry stays out of the list instead of breaking it.
      }
    }
    return records;
  };
  return {
    kind: 'localstorage',
    canStore() {
      const probe = `${prefix}:probe`;
      try {
        storage.setItem(probe, '1');
        storage.removeItem(probe);
        return true;
      } catch {
        return false;
      }
    },
    async readAll() {
      return readEntries();
    },
    async write(record) {
      const { bytes, ...rest } = record;
      storage.setItem(`${prefix}:${record.digest}`, JSON.stringify({ ...rest, base64: encodeBase64(normaliseBytes(bytes)) }));
    },
    async remove(digest) {
      storage.removeItem(`${prefix}:${digest}`);
    },
  };
}

function createMemoryBackend() {
  const rows = new Map();
  return {
    kind: 'memory',
    async readAll() {
      return [...rows.values()];
    },
    async write(record) {
      rows.set(record.digest, { ...record, bytes: normaliseBytes(record.bytes) });
    },
    async remove(digest) {
      rows.delete(digest);
    },
  };
}

function defaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

// The vault picks the first backend that the browser can keep, and a backend
// that runs out of room mid-visit hands its rows to memory, so a note never
// disappears while the page stays open.
export function createVault({ vault, indexedDb = globalThis.indexedDB, storage = defaultStorage() } = {}) {
  let active = null;
  let opening = null;

  async function resolveBackend() {
    if (active) return active;
    opening ??= (async () => {
      const database = await openIndexedDatabase({ vault, indexedDb });
      if (database) return createIndexedBackend(database, vault.storeName);
      const stored = storage ? createStorageBackend({ storage, prefix: vault.fallbackPrefix }) : null;
      if (stored?.canStore()) return stored;
      return createMemoryBackend();
    })();
    active = await opening;
    return active;
  }

  async function write(record) {
    const backend = await resolveBackend();
    try {
      await backend.write(record);
    } catch {
      const memory = createMemoryBackend();
      for (const row of await backend.readAll().catch(() => [])) await memory.write(row);
      await memory.write(record);
      active = memory;
    }
    return clipSummary(record);
  }

  async function readRecord(digest) {
    const rows = await (await resolveBackend()).readAll();
    const found = rows.find((row) => row.digest === digest);
    return found ? { ...found, bytes: normaliseBytes(found.bytes) } : null;
  }

  return {
    kind: async () => (await resolveBackend()).kind,
    isDurable: async () => (await resolveBackend()).kind !== 'memory',
    async listClips() {
      const rows = await (await resolveBackend()).readAll();
      return sortSummaries(rows.map(clipSummary));
    },
    async readClip(digest) {
      const record = await readRecord(digest);
      return record === null ? null : { ...clipSummary(record), bytes: record.bytes };
    },
    async saveClip(record) {
      return write({ ...record, bytes: normaliseBytes(record.bytes) });
    },
    async updateClip(digest, patch) {
      const record = await readRecord(digest);
      if (record === null) return null;
      return write({ ...record, ...patch, updatedAt: new Date().toISOString() });
    },
    async deleteClip(digest) {
      const backend = await resolveBackend();
      const record = await readRecord(digest);
      if (record === null) return false;
      await backend.remove(digest);
      return true;
    },
  };
}
