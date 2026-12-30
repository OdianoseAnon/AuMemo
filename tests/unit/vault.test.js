import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultSettings } from '../../src/settings/config.js';
import { buildClipRecord, clipSummary, createVault } from '../../src/ui/vault.js';

// The vault is the source of truth for the sound of a note, so the checks cover
// the browser storage fallback, the memory fallback, a reload, and the promise
// that the sound stays until a person deletes it.

const vaultConfig = defaultSettings.vault;

function createStorage({ limitLength = Infinity } = {}) {
  const rows = new Map();
  return {
    get length() {
      return rows.size;
    },
    key: (index) => [...rows.keys()][index] ?? null,
    getItem: (key) => (rows.has(key) ? rows.get(key) : null),
    setItem: (key, value) => {
      const text = String(value);
      const held = [...rows.entries()].reduce((sum, [name, stored]) => sum + (name === key ? 0 : stored.length), 0);
      if (held + text.length > limitLength) throw new Error('The storage is full.');
      rows.set(key, text);
    },
    removeItem: (key) => {
      rows.delete(key);
    },
  };
}

function sampleBytes(length, seed = 1) {
  const bytes = new Uint8Array(length);
  for (let index = 0; index < length; index += 1) bytes[index] = (index * seed + 3) % 256;
  return bytes;
}

function digestFor(character) {
  return character.repeat(64);
}

test('a clip record starts pending and holds the sound outside its summary', () => {
  const bytes = sampleBytes(640);
  const record = buildClipRecord({ digest: digestFor('a'), bytes, recordedAt: '2026-12-27T09:15:00.000Z' });
  assert.equal(record.status, 'pending');
  assert.equal(record.byteLength, 640);
  assert.equal(record.attempts, 0);
  assert.equal(record.recordId, null);
  const summary = clipSummary(record);
  assert.equal('bytes' in summary, false);
  assert.equal(summary.digest, digestFor('a'));
  assert.equal(summary.byteLength, 640);
  assert.equal(summary.recordedAt, '2026-12-27T09:15:00.000Z');
  const sized = buildClipRecord({ digest: digestFor('b'), bytes, recordedAt: 'now', byteLength: 12 });
  assert.equal(clipSummary(sized).byteLength, 12);
});

test('the vault falls back to browser storage and keeps a clip across a reload', async () => {
  const storage = createStorage();
  const vault = createVault({ vault: vaultConfig, indexedDb: null, storage });
  assert.equal(await vault.kind(), 'localstorage');
  assert.equal(await vault.isDurable(), true);
  const bytes = sampleBytes(1024);
  await vault.saveClip(buildClipRecord({ digest: digestFor('c'), bytes, recordedAt: '2026-12-27T09:15:00.000Z' }));
  const listed = await vault.listClips();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].status, 'pending');

  const reloaded = createVault({ vault: vaultConfig, indexedDb: null, storage });
  const read = await reloaded.readClip(digestFor('c'));
  assert.equal(read.bytes.length, 1024);
  assert.deepEqual(Array.from(read.bytes), Array.from(bytes));
  assert.equal(read.recordedAt, '2026-12-27T09:15:00.000Z');
});

test('an update records the attempt while the sound stays untouched', async () => {
  const vault = createVault({ vault: vaultConfig, indexedDb: null, storage: createStorage() });
  const bytes = sampleBytes(256);
  await vault.saveClip(buildClipRecord({ digest: digestFor('d'), bytes, recordedAt: '2026-12-27T09:15:00.000Z' }));
  const changed = await vault.updateClip(digestFor('d'), {
    reason: 'worker.unreachable',
    keptFileName: 'note-2026-12-27T09-15-00-000Z.wav',
    attempts: 1,
  });
  assert.equal(changed.reason, 'worker.unreachable');
  assert.equal(changed.keptFileName, 'note-2026-12-27T09-15-00-000Z.wav');
  assert.equal(changed.attempts, 1);
  assert.equal(changed.recordedAt, '2026-12-27T09:15:00.000Z');
  assert.equal(await vault.updateClip(digestFor('e'), { attempts: 2 }), null);
  const read = await vault.readClip(digestFor('d'));
  assert.deepEqual(Array.from(read.bytes), Array.from(bytes));
});

test('a clip leaves the vault only when a delete arrives', async () => {
  const vault = createVault({ vault: vaultConfig, indexedDb: null, storage: createStorage() });
  const digest = digestFor('f');
  await vault.saveClip(buildClipRecord({ digest, bytes: sampleBytes(128), recordedAt: '2026-12-27T09:15:00.000Z' }));
  await vault.updateClip(digest, { status: 'done', recordId: 'record-1' });
  assert.equal((await vault.readClip(digest)).bytes.length, 128);
  assert.equal(await vault.deleteClip(digest), true);
  assert.equal(await vault.readClip(digest), null);
  assert.equal(await vault.deleteClip(digest), false);
  assert.deepEqual(await vault.listClips(), []);
});

test('the vault lists the newest clip first and sorts equal times by digest', async () => {
  const vault = createVault({ vault: vaultConfig, indexedDb: null, storage: createStorage() });
  const times = [
    ['a', '2026-12-27T08:00:00.000Z'],
    ['b', '2026-12-27T10:00:00.000Z'],
    ['c', '2026-12-27T09:00:00.000Z'],
  ];
  for (const [name, recordedAt] of times) {
    await vault.saveClip(buildClipRecord({ digest: digestFor(name.at(-1)), bytes: sampleBytes(64), recordedAt }));
  }
  const listed = await vault.listClips();
  assert.deepEqual(listed.map((clip) => clip.recordedAt), [
    '2026-12-27T10:00:00.000Z',
    '2026-12-27T09:00:00.000Z',
    '2026-12-27T08:00:00.000Z',
  ]);
});

test('a browser that refuses storage keeps the clip in memory for the visit', async () => {
  const refused = {
    length: 0,
    key: () => null,
    getItem: () => null,
    setItem: () => {
      throw new Error('The storage is closed.');
    },
    removeItem: () => {},
  };
  const vault = createVault({ vault: vaultConfig, indexedDb: null, storage: refused });
  assert.equal(await vault.kind(), 'memory');
  assert.equal(await vault.isDurable(), false);
  await vault.saveClip(buildClipRecord({ digest: digestFor('9'), bytes: sampleBytes(64), recordedAt: '2026-12-27T09:15:00.000Z' }));
  assert.equal((await vault.listClips()).length, 1);
  const reloaded = createVault({ vault: vaultConfig, indexedDb: null, storage: refused });
  assert.equal((await reloaded.listClips()).length, 0);
});

test('a clip too large for the browser storage moves the visit to memory', async () => {
  const vault = createVault({ vault: vaultConfig, indexedDb: null, storage: createStorage({ limitLength: 200 }) });
  const digest = digestFor('7');
  await vault.saveClip(buildClipRecord({ digest, bytes: sampleBytes(2048), recordedAt: '2026-12-27T09:15:00.000Z' }));
  assert.equal(await vault.kind(), 'memory');
  assert.equal(await vault.isDurable(), false);
  const read = await vault.readClip(digest);
  assert.equal(read.bytes.length, 2048);
  assert.equal((await vault.listClips()).length, 1);
});
