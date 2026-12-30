// The page talks to the speech worker through this module. A note leaves the
// page as a manifest and a list of windows that the window plan cut, each window
// travels under its own index, so a repeated request lands on the same place and
// never makes a second copy. Every request carries a bounded number of tries
// with a growing pause between them, and a request that still fails answers with
// a code that the capture view turns into a plain sentence.

import { buildJobManifest, createWindowPlan, sliceWindowBytes } from '../audio/window-plan.js';

const silentWait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export function buildJobId({ digest, recordedAt }) {
  const stamp = String(recordedAt ?? '').replace(/[^0-9A-Za-z]/g, '');
  return `note-${stamp}-${String(digest ?? '').slice(0, 12)}`;
}

// The plan cuts the whole note into the windows that the worker accepts, and the
// manifest names each window with the size and the keep range it carries.
export function planNoteUpload({
  bytes,
  digest,
  recordedAt,
  jobId,
  keepFileName = null,
  windows = {},
  minimumDurationMs = 0,
}) {
  const plan = createWindowPlan(bytes, {
    sizeMs: windows.sizeMs,
    overlapMs: windows.overlapMs,
    minimumDurationMs,
  });
  const manifest = buildJobManifest({ plan, digest, jobId, recordedAt, keepFileName });
  const windowBytes = plan.windows.map((window) => sliceWindowBytes(bytes, window, plan.info));
  return Object.freeze({ plan, manifest, windowBytes });
}

export class WorkerRequestError extends Error {
  constructor(message, { code = 'worker.failed', status = 0, keptFileName = null } = {}) {
    super(message);
    this.name = 'WorkerRequestError';
    this.code = code;
    this.status = status;
    this.keptFileName = keptFileName;
  }
}

// A request earns another try when the worker was busy, when the connection
// dropped, or when the page could not reach the worker at all. A refusal that
// names a bad manifest or a missing window earns none.
export function shouldRetryRequest({ status, attempt, maxAttempts }) {
  if (attempt >= maxAttempts) return false;
  return status === 0 || status === 408 || status === 429 || status >= 500;
}

export async function withRetries(action, { maxAttempts, backoffMs, wait = silentWait, onRetry = null }) {
  let attempt = 1;
  for (;;) {
    try {
      return await action(attempt);
    } catch (error) {
      const status = error?.status ?? 0;
      if (!shouldRetryRequest({ status, attempt, maxAttempts })) throw error;
      const delayMs = backoffMs * 2 ** (attempt - 1);
      onRetry?.({ attempt, maxAttempts, delayMs });
      await wait(delayMs);
      attempt += 1;
    }
  }
}

async function sendRequest(fetchImpl, url, { method = 'GET', headers = {}, body, requestTimeoutMs = 0 }) {
  const controller = typeof AbortController === 'function' && requestTimeoutMs > 0 ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), requestTimeoutMs) : null;
  let response;
  try {
    response = await fetchImpl(url, { method, headers, body, signal: controller?.signal });
  } catch {
    throw new WorkerRequestError('The speech worker could not be reached.', { code: 'worker.unreachable', status: 0 });
  } finally {
    if (timer) clearTimeout(timer);
  }
  const text = await response.text();
  let payload = {};
  try {
    payload = text.length === 0 ? {} : JSON.parse(text);
  } catch {
    payload = {};
  }
  if (!response.ok) {
    throw new WorkerRequestError(payload.error ?? 'The speech worker could not finish the note.', {
      code: payload.code ?? 'worker.failed',
      status: response.status,
      keptFileName: payload.keptFileName ?? null,
    });
  }
  return payload;
}

function jobUrl(jobsPath, jobId) {
  return `${jobsPath}/${encodeURIComponent(jobId)}`;
}

function retryOptions(upload, extra = {}) {
  return { maxAttempts: upload.maxAttempts, backoffMs: upload.backoffMs, ...extra };
}

// The whole note reaches the worker in four steps: one job, one request per
// window, and one finish call. The finish call reads the receipt of a finished
// job when it repeats, so a lost answer never writes a second record.
export async function uploadNote({
  manifest,
  windowBytes,
  jobsPath,
  upload,
  fetchImpl = globalThis.fetch,
  onProgress = null,
  onRetry = null,
  wait = silentWait,
}) {
  const options = retryOptions(upload, { wait, onRetry });
  const timeout = upload.requestTimeoutMs;
  await withRetries(() => sendRequest(fetchImpl, jobsPath, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(manifest),
    requestTimeoutMs: timeout,
  }), options);
  for (let index = 0; index < windowBytes.length; index += 1) {
    const target = `${jobUrl(jobsPath, manifest.jobId)}/windows/${index}`;
    await withRetries(() => sendRequest(fetchImpl, target, {
      method: 'PUT',
      headers: { 'Content-Type': 'audio/wav' },
      body: windowBytes[index],
      requestTimeoutMs: timeout,
    }), options);
    onProgress?.({ windowIndex: index, windowCount: windowBytes.length });
  }
  const finished = await withRetries(() => sendRequest(fetchImpl, `${jobUrl(jobsPath, manifest.jobId)}/complete`, {
    method: 'POST',
    requestTimeoutMs: timeout,
  }), options);
  return Object.freeze({
    recordId: finished.recordId,
    diagnostics: finished.diagnostics ?? null,
    replayed: finished.replayed === true,
  });
}

// A job that gave up halfway leaves scratch windows on the worker, so the page
// asks the worker to remove the folder as soon as a note stops. A worker that
// already removed it, or one that is gone, answers with the same quiet result.
export async function discardJob({ jobId, jobsPath, requestTimeoutMs = 0, fetchImpl = globalThis.fetch }) {
  try {
    await sendRequest(fetchImpl, jobUrl(jobsPath, jobId), { method: 'DELETE', requestTimeoutMs });
    return true;
  } catch {
    return false;
  }
}
