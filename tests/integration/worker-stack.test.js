import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadSettings } from '../../src/settings/config.js';
import { startServiceStack } from '../../src/stack/service-stack.js';
import { startUiServer } from '../../src/ui/ui-server.js';
import { startWorkerServer, listJobFolders } from '../../src/worker/worker-server.js';
import { digestBytes } from '../../src/shared/content-digest.js';
import { buildJobId, planNoteUpload, uploadNote } from '../../src/ui/worker-client.js';
import { buildWavFile } from '../fixtures/audio-fixtures.js';

// The stack test drives the page server, the loopback worker, and the client
// modules together. It covers the whole note, a windowed note, a repeated
// window, a refused manifest, a kept clip, the redaction step, the seam merge,
// and a worker that is closed while the page stays open.

const recordedAt = '2026-12-27T09:15:00.000Z';

async function withStack(run, { overrides = {}, segmentsForWindow } = {}) {
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'aumemo-stack-'));
  const settings = loadSettings({ dataRoot, ...overrides });
  const stack = await startServiceStack({ settings, uiPort: 0, workerPort: 0, segmentsForWindow });
  try {
    await run({ settings, stack, dataRoot });
  } finally {
    await stack.close();
    await rm(dataRoot, { recursive: true, force: true });
  }
}

function jobsPathFor(stack, settings) {
  return `${stack.uiUrl}${settings.worker.clientPath}`;
}

async function planNote({ settings, bytes, keepFileName = null }) {
  const { digest } = await digestBytes(bytes);
  const jobId = buildJobId({ digest, recordedAt });
  const planned = planNoteUpload({
    bytes,
    digest,
    recordedAt,
    jobId,
    keepFileName,
    windows: settings.windows,
    minimumDurationMs: settings.audio.minimumDurationMs,
  });
  return { digest, jobId, planned };
}

async function sendNote({ settings, stack, bytes, keepFileName = null }) {
  const { digest, jobId, planned } = await planNote({ settings, bytes, keepFileName });
  const result = await uploadNote({
    manifest: planned.manifest,
    windowBytes: planned.windowBytes,
    jobsPath: jobsPathFor(stack, settings),
    upload: settings.upload,
  });
  return { digest, jobId, planned, result };
}

async function readRecord(settings, recordId) {
  return JSON.parse(await readFile(path.join(settings.dataRoot, 'records', `${recordId}.json`), 'utf8'));
}

test('one note through the page relay becomes a record and leaves no scratch copy', async () => {
  await withStack(async ({ settings, stack }) => {
    const bytes = buildWavFile();
    const { digest, result } = await sendNote({ settings, stack, bytes });
    assert.match(result.recordId, /^record-/);
    assert.equal(result.replayed, false);
    const record = await readRecord(settings, result.recordId);
    assert.equal(record.title, 'Bank call mortgage need');
    assert.equal(record.audio.digest, digest);
    assert.equal(record.audio.windowCount, 1);
    assert.equal(record.diagnostics.engineName, 'scripted-worker');
    assert.equal(record.transcript.text.includes('Um,'), false);
    const records = await readdir(path.join(settings.dataRoot, 'records'));
    assert.equal(records.filter((name) => name.endsWith('.json')).length, 1);
    const clips = await readdir(path.join(settings.dataRoot, 'recordings'));
    assert.equal(clips.length, 1);
    const kept = await readFile(path.join(settings.dataRoot, 'recordings', clips[0]));
    assert.equal(Buffer.compare(kept, bytes), 0);
    assert.deepEqual(await listJobFolders(settings), []);
    const payload = await (await fetch(`${stack.uiUrl}/api/entries`)).json();
    assert.equal(payload.entries.length, 1);
    assert.equal(payload.entries[0].diagnostics.engineName, 'scripted-worker');
    assert.equal(payload.entries[0].diagnostics.windowCount, 1);
    assert.deepEqual(payload.keptClips, []);
    assert.equal(payload.client.workerPath, settings.worker.clientPath);
  });
});

test('a long note splits into windows, joins at the seams, and rebuilds the same recording', async () => {
  await withStack(async ({ settings, stack }) => {
    const bytes = buildWavFile({ dataSizeBytes: 1440000 });
    const { digest, jobId, result } = await sendNote({ settings, stack, bytes });
    const record = await readRecord(settings, result.recordId);
    assert.equal(record.audio.windowCount, 3);
    assert.equal(record.audio.durationMs, 45000);
    assert.equal(record.audio.digest, digest);
    assert.deepEqual(record.transcript.seam, { windowCount: 3, trimmedCount: 0, keepBothCount: 0 });
    assert.equal(record.transcript.text, 'I need to call the bank about the mortgage tomorrow. The rate letter arrived and the deadline is Friday.');
    const clips = await readdir(path.join(settings.dataRoot, 'recordings'));
    assert.equal(clips.length, 1);
    assert.equal(Buffer.compare(await readFile(path.join(settings.dataRoot, 'recordings', clips[0])), bytes), 0);
    assert.deepEqual(await listJobFolders(settings), []);
    const replay = await fetch(`${jobsPathFor(stack, settings)}/${jobId}/complete`, { method: 'POST' });
    assert.equal(replay.status, 200);
    const body = await replay.json();
    assert.equal(body.replayed, true);
    assert.equal(body.recordId, result.recordId);
    const records = await readdir(path.join(settings.dataRoot, 'records'));
    assert.equal(records.filter((name) => name.endsWith('.json')).length, 1);
  });
});

test('a window sent twice under the same index lands as one copy and finishes once', async () => {
  await withStack(async ({ settings, stack }) => {
    const bytes = buildWavFile({ dataSizeBytes: 1440000 });
    const { jobId, planned } = await planNote({ settings, bytes });
    const jobsPath = jobsPathFor(stack, settings);
    const created = await fetch(jobsPath, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(planned.manifest),
    });
    assert.equal(created.status, 200);
    assert.deepEqual(await created.json().then((body) => body.missing), [0, 1, 2]);
    for (const index of [0, 0, 1, 2]) {
      const pinned = await fetch(`${jobsPath}/${jobId}/windows/${index}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'audio/wav' },
        body: planned.windowBytes[index],
      });
      assert.equal(pinned.status, 200);
    }
    const done = await fetch(`${jobsPath}/${jobId}/complete`, { method: 'POST' });
    assert.equal(done.status, 200);
    const finished = await done.json();
    assert.match(finished.recordId, /^record-/);
    const records = await readdir(path.join(settings.dataRoot, 'records'));
    assert.equal(records.filter((name) => name.endsWith('.json')).length, 1);
    assert.deepEqual(await listJobFolders(settings), []);
  });
});

test('windows that do not match the digest of the manifest are refused and the scratch folder is gone', async () => {
  await withStack(async ({ settings, stack }) => {
    const bytes = buildWavFile();
    const { jobId, planned } = await planNote({ settings, bytes });
    const jobsPath = jobsPathFor(stack, settings);
    const broken = { ...planned.manifest, digest: 'c'.repeat(64) };
    await fetch(jobsPath, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(broken),
    });
    const pinned = await fetch(`${jobsPath}/${jobId}/windows/0`, {
      method: 'PUT',
      headers: { 'Content-Type': 'audio/wav' },
      body: planned.windowBytes[0],
    });
    assert.equal(pinned.status, 200);
    const finished = await fetch(`${jobsPath}/${jobId}/complete`, { method: 'POST' });
    assert.equal(finished.status, 422);
    const body = await finished.json();
    assert.equal(body.code, 'worker.manifest-mismatch');
    assert.equal(body.keptFileName, null);
    assert.deepEqual(await listJobFolders(settings), []);
  });
});

test('a note shorter than the shortest note keeps its recording and reports the kept name', async () => {
  await withStack(async ({ settings, stack }) => {
    const bytes = buildWavFile({ dataSizeBytes: 1600 });
    const { jobId, planned } = await planNote({ settings, bytes });
    const jobsPath = jobsPathFor(stack, settings);
    await fetch(jobsPath, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(planned.manifest),
    });
    await fetch(`${jobsPath}/${jobId}/windows/0`, { method: 'PUT', body: planned.windowBytes[0] });
    const finished = await fetch(`${jobsPath}/${jobId}/complete`, { method: 'POST' });
    assert.equal(finished.status, 422);
    const body = await finished.json();
    assert.equal(body.code, 'audio.duration-too-short');
    assert.match(body.keptFileName, /^note-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.wav$/);
    const kept = await readFile(path.join(settings.dataRoot, 'recordings', body.keptFileName));
    assert.equal(Buffer.compare(kept, bytes), 0);
    assert.deepEqual(await listJobFolders(settings), []);
    const payload = await (await fetch(`${stack.uiUrl}/api/entries`)).json();
    assert.equal(payload.entries.length, 0);
    assert.deepEqual(payload.keptClips, [{ fileName: body.keptFileName, byteLength: bytes.length }]);
    assert.equal(payload.client.vault.databaseName, settings.vault.databaseName);
    assert.equal(payload.client.windows.sizeMs, settings.windows.sizeMs);
    assert.equal(payload.client.upload.maxAttempts, settings.upload.maxAttempts);
    assert.equal(payload.client.minimumDurationMs, settings.audio.minimumDurationMs);
  });
});

test('a spoken address is redacted while the confidence and the audio facts stay', async () => {
  const script = [{
    text: 'Um, mail ada@example.com about the bill tomorrow.',
    startMs: 0,
    endMs: 3000,
    confidence: 0.92,
    words: [{ text: 'bill', confidence: 0.4 }],
  }];
  await withStack(async ({ settings, stack }) => {
    const bytes = buildWavFile();
    const { result } = await sendNote({ settings, stack, bytes });
    const record = await readRecord(settings, result.recordId);
    assert.equal(record.transcript.text, 'Mail removed email address about the bill tomorrow.');
    assert.equal(record.transcript.text.includes('ada@example.com'), false);
    assert.deepEqual(record.transcript.redaction, { appliedCount: 1, patternIds: ['email'] });
    assert.equal(record.diagnostics.redactionAppliedCount, 1);
    assert.deepEqual(record.diagnostics.redactionPatternIds, ['email']);
    assert.deepEqual(record.transcript.lowConfidence, ['bill']);
    assert.equal(record.transcript.reviewSuggested, true);
    assert.equal(record.audio.sampleRateHz, 16000);
    assert.equal(record.audio.channelCount, 1);
    assert.equal(record.audio.durationMs, 1000);
  }, { segmentsForWindow: () => script });
});

test('two windows that share their seam words leave the repeat out of the record', async () => {
  const scripts = [
    [{
      text: 'call the bank about the mortgage tomorrow',
      startMs: 0,
      endMs: 4000,
      confidence: 0.9,
      words: [],
    }],
    [{
      text: 'bank about the mortgage tomorrow at noon',
      startMs: 0,
      endMs: 4000,
      confidence: 0.9,
      words: [],
    }],
    [],
  ];
  await withStack(async ({ settings, stack }) => {
    const bytes = buildWavFile({ dataSizeBytes: 1440000 });
    const { result } = await sendNote({ settings, stack, bytes });
    const record = await readRecord(settings, result.recordId);
    assert.equal(record.transcript.text, 'Call the bank about the mortgage tomorrow at noon');
    assert.deepEqual(record.transcript.seam, { windowCount: 3, trimmedCount: 1, keepBothCount: 0 });
    assert.equal(record.diagnostics.seamTrimmedCount, 1);
    assert.equal(record.diagnostics.seamKeepBothCount, 0);
    assert.equal(record.transcript.segments.length, 2);
    assert.equal(record.transcript.segments[1].startMs, 18000);
    assert.equal(record.audio.windowCount, 3);
  }, { segmentsForWindow: (index) => scripts[index] ?? [] });
});

test('a worker that is closed answers with one plain sentence while the page stays open', async () => {
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'aumemo-closed-'));
  const settings = loadSettings({ dataRoot });
  const worker = await startWorkerServer({ settings, port: 0 });
  const page = await startUiServer({ settings, port: 0, workerUrl: worker.url });
  try {
    const health = await fetch(`${worker.url}${settings.worker.healthPath}`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).status, 'ready');
    await worker.close();
    const answer = await fetch(`${page.url}${settings.worker.clientPath}`, { method: 'POST', body: '{}' });
    assert.equal(answer.status, 502);
    const body = await answer.json();
    assert.equal(body.code, 'worker.unreachable');
    assert.equal(body.error, 'The speech worker did not answer.');
    const bytes = buildWavFile();
    const { planned } = await planNote({ settings, bytes });
    await assert.rejects(
      uploadNote({
        manifest: planned.manifest,
        windowBytes: planned.windowBytes,
        jobsPath: `${page.url}${settings.worker.clientPath}`,
        upload: { maxAttempts: 2, backoffMs: 1, requestTimeoutMs: 5000 },
      }),
      { code: 'worker.unreachable' },
    );
  } finally {
    await page.close();
    await worker.close();
    await rm(dataRoot, { recursive: true, force: true });
  }
});


