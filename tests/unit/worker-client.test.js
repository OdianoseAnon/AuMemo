import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultSettings } from '../../src/settings/config.js';
import { sha256HexSync } from '../../src/shared/content-digest.js';
import { validateJobManifest } from '../../src/audio/window-plan.js';
import {
  WorkerRequestError,
  buildJobId,
  discardJob,
  planNoteUpload,
  shouldRetryRequest,
  uploadNote,
  withRetries,
} from '../../src/ui/worker-client.js';

// The page sends a note to the speech worker as one job, one request per window,
// and one finish call. The checks cover the order of those requests, the bounded
// retry with its growing pause, and the errors that earn one try only.

const jobsPath = '/api/worker/jobs';

function answer(status, payload) {
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(payload) };
}

function planFor({ dataSizeBytes = 32000, recordedAt = '2026-12-27T09:15:00.000Z' } = {}) {
  const bytes = new Uint8Array(44 + dataSizeBytes);
  const view = new DataView(bytes.buffer);
  const text = (offset, value) => {
    for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + dataSizeBytes, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, dataSizeBytes, true);
  const digest = sha256HexSync(bytes);
  const jobId = buildJobId({ digest, recordedAt });
  const planned = planNoteUpload({
    bytes,
    digest,
    recordedAt,
    jobId,
    windows: defaultSettings.windows,
    minimumDurationMs: defaultSettings.audio.minimumDurationMs,
  });
  return { bytes, digest, jobId, planned };
}

test('a job id names the time and the start of the digest, and the manifest accepts it', () => {
  const { digest, jobId, planned } = planFor();
  assert.equal(jobId, `note-20261227T091500000Z-${digest.slice(0, 12)}`);
  assert.match(jobId, /^[A-Za-z0-9-]{1,80}$/);
  assert.equal(validateJobManifest(planned.manifest), true);
  assert.equal(buildJobId({ digest: 'f'.repeat(64), recordedAt: 'soon' }), `note-soon-${'f'.repeat(12)}`);
});

test('a long note becomes the windows that the settings name', () => {
  const { planned } = planFor({ dataSizeBytes: 1440000 });
  assert.equal(planned.windowBytes.length, 3);
  assert.equal(planned.manifest.windowCount, 3);
  assert.deepEqual(planned.windowBytes.map((bytes) => bytes.length), [640044, 640044, 288044]);
  assert.equal(planned.plan.durationMs, 45000);
});

test('the note reaches the worker as one job, one request per window, and one finish call', async () => {
  const { jobId, planned } = planFor({ dataSizeBytes: 1440000 });
  const calls = [];
  const progress = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (options.method === 'PUT') return answer(200, { jobId, index: 0, ready: false });
    if (url.endsWith('/complete')) return answer(200, { recordId: 'record-1', diagnostics: { engineName: 'scripted-worker' } });
    return answer(200, { jobId, missing: [0, 1, 2], ready: false });
  };
  const result = await uploadNote({
    manifest: planned.manifest,
    windowBytes: planned.windowBytes,
    jobsPath,
    upload: defaultSettings.upload,
    fetchImpl,
    wait: async () => {},
    onProgress: (step) => progress.push(step),
  });
  assert.deepEqual(calls.map((call) => `${call.options.method} ${call.url}`), [
    `POST ${jobsPath}`,
    `PUT ${jobsPath}/${jobId}/windows/0`,
    `PUT ${jobsPath}/${jobId}/windows/1`,
    `PUT ${jobsPath}/${jobId}/windows/2`,
    `POST ${jobsPath}/${jobId}/complete`,
  ]);
  assert.equal(calls[0].options.headers['Content-Type'], 'application/json');
  assert.equal(JSON.parse(calls[0].options.body).digest, planned.manifest.digest);
  assert.equal(calls[1].options.headers['Content-Type'], 'audio/wav');
  assert.equal(calls[1].options.body.length, 640044);
  assert.deepEqual(progress, [
    { windowIndex: 0, windowCount: 3 },
    { windowIndex: 1, windowCount: 3 },
    { windowIndex: 2, windowCount: 3 },
  ]);
  assert.equal(result.recordId, 'record-1');
  assert.equal(result.replayed, false);
  assert.deepEqual(result.diagnostics, { engineName: 'scripted-worker' });
});

test('a busy worker earns another try after a growing pause and the note still lands', async () => {
  const { jobId, planned } = planFor();
  const waits = [];
  const seen = [];
  let attempts = 0;
  const fetchImpl = async (url, options) => {
    if (options.method === 'PUT') {
      attempts += 1;
      if (attempts <= 2) return answer(503, { code: 'worker.busy', error: 'Try again.' });
      return answer(200, { jobId, index: 0, ready: true });
    }
    if (url.endsWith('/complete')) return answer(200, { recordId: 'record-2', replayed: true });
    return answer(200, { jobId, missing: [0], ready: false });
  };
  const result = await uploadNote({
    manifest: planned.manifest,
    windowBytes: planned.windowBytes,
    jobsPath,
    upload: { maxAttempts: 3, backoffMs: 5, requestTimeoutMs: 1000 },
    fetchImpl,
    wait: async (delayMs) => waits.push(delayMs),
    onRetry: (step) => seen.push(step.attempt),
  });
  assert.equal(attempts, 3);
  assert.deepEqual(waits, [5, 10]);
  assert.deepEqual(seen, [1, 2]);
  assert.equal(result.recordId, 'record-2');
  assert.equal(result.replayed, true);
});

test('a refusal that names a bad window earns one try only', async () => {
  const { planned } = planFor();
  let windowCalls = 0;
  const fetchImpl = async (url, options) => {
    if (options.method === 'PUT') {
      windowCalls += 1;
      return answer(400, { code: 'worker.window-mismatch', error: 'A window does not hold the bytes.' });
    }
    return answer(200, { jobId: planned.manifest.jobId, missing: [0], ready: false });
  };
  await assert.rejects(
    uploadNote({
      manifest: planned.manifest,
      windowBytes: planned.windowBytes,
      jobsPath,
      upload: { maxAttempts: 3, backoffMs: 1, requestTimeoutMs: 1000 },
      fetchImpl,
      wait: async () => {},
    }),
    (error) => {
      assert.ok(error instanceof WorkerRequestError);
      assert.equal(error.code, 'worker.window-mismatch');
      assert.equal(error.status, 400);
      return true;
    },
  );
  assert.equal(windowCalls, 1);
});

test('a worker that is gone answers with the unreachable code after every try', async () => {
  const { planned } = planFor();
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    throw new Error('The connection dropped.');
  };
  await assert.rejects(
    uploadNote({
      manifest: planned.manifest,
      windowBytes: planned.windowBytes,
      jobsPath,
      upload: { maxAttempts: 2, backoffMs: 1, requestTimeoutMs: 1000 },
      fetchImpl,
      wait: async () => {},
    }),
    (error) => {
      assert.equal(error.code, 'worker.unreachable');
      assert.equal(error.status, 0);
      return true;
    },
  );
  assert.equal(calls, 2);
});

test('the retry rule names the statuses that earn another try', () => {
  const base = { attempt: 1, maxAttempts: 3 };
  assert.equal(shouldRetryRequest({ ...base, status: 0 }), true);
  assert.equal(shouldRetryRequest({ ...base, status: 408 }), true);
  assert.equal(shouldRetryRequest({ ...base, status: 429 }), true);
  assert.equal(shouldRetryRequest({ ...base, status: 500 }), true);
  assert.equal(shouldRetryRequest({ ...base, status: 400 }), false);
  assert.equal(shouldRetryRequest({ ...base, status: 422 }), false);
  assert.equal(shouldRetryRequest({ attempt: 3, maxAttempts: 3, status: 503 }), false);
  assert.equal(shouldRetryRequest({ attempt: 4, maxAttempts: 3, status: 400 }), false);
});

test('the retry loop stops after the last try and lets the failure through', async () => {
  let calls = 0;
  const waits = [];
  await assert.rejects(
    withRetries(async () => {
      calls += 1;
      throw new WorkerRequestError('Busy.', { code: 'worker.busy', status: 503 });
    }, { maxAttempts: 3, backoffMs: 2, wait: async (delayMs) => waits.push(delayMs) }),
    { code: 'worker.busy' },
  );
  assert.equal(calls, 3);
  assert.deepEqual(waits, [2, 4]);
  assert.equal(await withRetries(async (attempt) => attempt, { maxAttempts: 2, backoffMs: 1 }), 1);
});

test('a discard job reads as done whether the worker answered or was gone', async () => {
  assert.equal(await discardJob({ jobId: 'note-one', jobsPath, fetchImpl: async () => answer(200, { purged: true }) }), true);
  assert.equal(await discardJob({
    jobId: 'note-one',
    jobsPath,
    fetchImpl: async () => {
      throw new Error('The worker is gone.');
    },
  }), false);
  const calls = [];
  await discardJob({
    jobId: 'note-one',
    jobsPath,
    fetchImpl: async (url, options) => {
      calls.push(`${options.method} ${url}`);
      return answer(200, { purged: true });
    },
  });
  assert.deepEqual(calls, [`DELETE ${jobsPath}/note-one`]);
});
