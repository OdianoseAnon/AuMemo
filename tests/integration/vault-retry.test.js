import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { modelWeightsPath } from '../../src/audio/local-speech-engine.js';
import { loadSettings } from '../../src/settings/config.js';
import { startServiceStack } from '../../src/stack/service-stack.js';
import { startUiServer } from '../../src/ui/ui-server.js';
import { listJobFolders } from '../../src/worker/worker-server.js';
import { digestBytes } from '../../src/shared/content-digest.js';
import { buildClipRecord, createVault } from '../../src/ui/vault.js';
import { buildJobId, discardJob, planNoteUpload, uploadNote } from '../../src/ui/worker-client.js';
import { buildWavFile } from '../fixtures/audio-fixtures.js';

// The vault holds the sound of a note across a closed worker and a reload, the
// failed attempt leaves the clip waiting with its reason, the retry turns the
// same clip into a record, and the clip stays until a delete arrives. A local
// runtime that fails also leaves the clip in the vault for a later try.

const stubRuntime = fileURLToPath(new URL('../fixtures/stub-speech-runtime.js', import.meta.url));

function createStorage() {
  const rows = new Map();
  return {
    get length() {
      return rows.size;
    },
    key: (index) => [...rows.keys()][index] ?? null,
    getItem: (key) => (rows.has(key) ? rows.get(key) : null),
    setItem: (key, value) => {
      rows.set(key, String(value));
    },
    removeItem: (key) => {
      rows.delete(key);
    },
  };
}

async function sendClip({ vault, digest, client }) {
  const clip = await vault.readClip(digest);
  const jobId = buildJobId({ digest: clip.digest, recordedAt: clip.recordedAt });
  try {
    const planned = planNoteUpload({
      bytes: clip.bytes,
      digest: clip.digest,
      recordedAt: clip.recordedAt,
      jobId,
      keepFileName: clip.keptFileName,
      windows: client.windows,
      minimumDurationMs: client.minimumDurationMs,
    });
    const result = await uploadNote({
      manifest: planned.manifest,
      windowBytes: planned.windowBytes,
      jobsPath: client.jobsPath,
      upload: client.upload,
    });
    await vault.updateClip(digest, { status: 'done', recordId: result.recordId, reason: null });
    return result;
  } catch (error) {
    await discardJob({ jobId, jobsPath: client.jobsPath });
    await vault.updateClip(digest, {
      status: 'pending',
      reason: error.code ?? 'worker.failed',
      keptFileName: error.keptFileName ?? clip.keptFileName ?? null,
      attempts: (clip.attempts ?? 0) + 1,
    });
    throw error;
  }
}

test('a note that failed while the worker was closed lands after a reload and a retry', async () => {
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'aumemo-vault-'));
  const settings = loadSettings({ dataRoot });
  const storage = createStorage();
  const vault = createVault({ vault: settings.vault, indexedDb: null, storage });
  const client = {
    jobsPath: '',
    windows: settings.windows,
    upload: { maxAttempts: 2, backoffMs: 5, requestTimeoutMs: 5000 },
    minimumDurationMs: settings.audio.minimumDurationMs,
  };
  const page = await startUiServer({ settings, port: 0 });
  let stack = null;
  try {
    const bytes = buildWavFile();
    const recordedAt = '2026-12-27T09:15:00.000Z';
    const { digest } = await digestBytes(bytes);
    await vault.saveClip(buildClipRecord({ digest, bytes, recordedAt }));
    client.jobsPath = `${page.url}${settings.worker.clientPath}`;
    await assert.rejects(sendClip({ vault, digest, client }), { code: 'worker.unreachable' });
    const waiting = (await vault.listClips())[0];
    assert.equal(waiting.status, 'pending');
    assert.equal(waiting.reason, 'worker.unreachable');
    assert.equal(waiting.attempts, 1);
    assert.equal((await vault.readClip(digest)).bytes.length, bytes.length);

    const reloaded = createVault({ vault: settings.vault, indexedDb: null, storage });
    const afterReload = await reloaded.listClips();
    assert.equal(afterReload.length, 1);
    assert.equal(afterReload[0].digest, digest);

    stack = await startServiceStack({ settings, uiPort: 0, workerPort: 0 });
    client.jobsPath = `${stack.uiUrl}${settings.worker.clientPath}`;
    const result = await sendClip({ vault: reloaded, digest, client });
    assert.match(result.recordId, /^record-/);
    const done = (await reloaded.listClips())[0];
    assert.equal(done.status, 'done');
    assert.equal(done.recordId, result.recordId);
    assert.equal(done.reason, null);
    assert.equal((await reloaded.readClip(digest)).bytes.length, bytes.length);
    const records = await readdir(path.join(settings.dataRoot, 'records'));
    assert.equal(records.filter((name) => name.endsWith('.json')).length, 1);
    const clips = await readdir(path.join(settings.dataRoot, 'recordings'));
    assert.equal(clips.length, 1);
    assert.equal(Buffer.compare(await readFile(path.join(settings.dataRoot, 'recordings', clips[0])), bytes), 0);
    assert.deepEqual(await listJobFolders(settings), []);

    assert.equal(await reloaded.deleteClip(digest), true);
    assert.deepEqual(await reloaded.listClips(), []);
    const afterDelete = createVault({ vault: settings.vault, indexedDb: null, storage });
    assert.deepEqual(await afterDelete.listClips(), []);
    const kept = await readdir(path.join(settings.dataRoot, 'records'));
    assert.equal(kept.filter((name) => name.endsWith('.json')).length, 1);
  } finally {
    if (stack) await stack.close();
    await page.close();
    await rm(dataRoot, { recursive: true, force: true });
  }
});

test('a note whose local runtime fails stays in the vault and lands once the weights leave', async () => {
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'aumemo-vault-local-'));
  const settings = loadSettings({
    dataRoot,
    modelRoot: path.join(dataRoot, 'models'),
    transcription: { local: { runtime: process.execPath, runtimeArguments: [stubRuntime, '--stub-fail-on-second-window'] } },
  });
  const storage = createStorage();
  const vault = createVault({ vault: settings.vault, indexedDb: null, storage });
  const stack = await startServiceStack({ settings, uiPort: 0, workerPort: 0 });
  try {
    const bytes = buildWavFile({ dataSizeBytes: 1440000 });
    const recordedAt = '2026-12-27T09:15:00.000Z';
    const { digest } = await digestBytes(bytes);
    await mkdir(settings.modelRoot, { recursive: true });
    await writeFile(modelWeightsPath(settings), 'stand in weights');
    await vault.saveClip(buildClipRecord({ digest, bytes, recordedAt }));
    const client = {
      jobsPath: `${stack.uiUrl}${settings.worker.clientPath}`,
      windows: settings.windows,
      upload: { maxAttempts: 2, backoffMs: 5, requestTimeoutMs: 5000 },
      minimumDurationMs: settings.audio.minimumDurationMs,
    };
    const error = await sendClip({ vault, digest, client }).catch((reason) => reason);
    assert.equal(error.code, 'transcription.runtime-failed');
    assert.equal(error.status, 422);
    const waiting = (await vault.listClips())[0];
    assert.equal(waiting.status, 'pending');
    assert.equal(waiting.reason, 'transcription.runtime-failed');
    assert.equal(waiting.keptFileName, error.keptFileName);
    assert.equal((await vault.readClip(digest)).bytes.length, bytes.length);
    assert.deepEqual(await listJobFolders(settings), []);
    assert.deepEqual(await readdir(path.join(settings.dataRoot, 'transcripts')), []);

    await rm(modelWeightsPath(settings));
    const result = await sendClip({ vault, digest, client });
    assert.match(result.recordId, /^record-/);
    const done = (await vault.listClips())[0];
    assert.equal(done.status, 'done');
    assert.equal(done.recordId, result.recordId);
    const records = await readdir(path.join(settings.dataRoot, 'records'));
    assert.equal(records.filter((name) => name.endsWith('.json')).length, 1);
    const clips = await readdir(path.join(settings.dataRoot, 'recordings'));
    assert.deepEqual(clips, [waiting.keptFileName]);
    assert.equal(Buffer.compare(await readFile(path.join(settings.dataRoot, 'recordings', clips[0])), bytes), 0);
    assert.deepEqual(await listJobFolders(settings), []);
    const record = JSON.parse(await readFile(path.join(settings.dataRoot, 'records', `${result.recordId}.json`), 'utf8'));
    assert.equal(record.transcript.engineName, 'scripted-worker');
    const payload = await (await fetch(`${stack.uiUrl}/api/entries`)).json();
    assert.deepEqual(payload.keptClips, []);
  } finally {
    await stack.close();
    await rm(dataRoot, { recursive: true, force: true });
  }
});

test('the stack reports both services ready and closes them together', async () => {
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'aumemo-stack-health-'));
  const settings = loadSettings({ dataRoot });
  const stack = await startServiceStack({ settings, uiPort: 0, workerPort: 0 });
  try {
    assert.equal(stack.health.worker.status, 'ready');
    assert.equal(stack.health.worker.service, 'transcription-worker');
    assert.equal(stack.health.pageEntries, 0);
    const health = await fetch(`${stack.workerUrl}${settings.worker.healthPath}`);
    assert.equal(health.status, 200);
    assert.equal((await fetch(stack.uiUrl)).status, 200);
  } finally {
    await stack.close();
  }
  await assert.rejects(fetch(stack.uiUrl));
  await assert.rejects(fetch(`${stack.workerUrl}${settings.worker.healthPath}`));
  await rm(dataRoot, { recursive: true, force: true });
});
