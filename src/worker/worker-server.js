import { createServer } from 'node:http';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { defaultSettings, resolveDataPath } from '../settings/config.js';
import { AppError } from '../shared/app-error.js';
import { readEnginePresence } from '../audio/local-speech-engine.js';
import { validateJobManifest, windowFilePathName } from '../audio/window-plan.js';
import { runWindowPipeline } from './window-pipeline.js';

// The transcription worker is ephemeral on purpose: it listens on the loopback
// address alone, holds each job as a folder of window files beside one manifest,
// and removes that folder when the job finishes or stops. Nothing in the scratch
// folder outlives the request that made it, and a small receipt beside the folder
// lets a repeated finish call read the record that the first call wrote.

const jobIdPattern = /^[A-Za-z0-9-]{1,80}$/;

export function jobFolderPath(settings, jobId) {
  return resolveDataPath(settings, settings.worker.jobsFolder, jobId);
}

export function receiptFilePath(settings, jobId) {
  return resolveDataPath(settings, settings.worker.receiptFolder, `${jobId}.json`);
}

function manifestFilePath(settings, jobId) {
  return path.join(jobFolderPath(settings, jobId), 'manifest.json');
}

function requireJobId(jobId) {
  if (!jobIdPattern.test(String(jobId ?? ''))) {
    throw new AppError('worker.job-missing', 'The worker holds no job of that name.', { jobId: String(jobId ?? '') });
  }
  return String(jobId);
}

async function readManifest(settings, jobId) {
  try {
    return JSON.parse(await readFile(manifestFilePath(settings, jobId), 'utf8'));
  } catch {
    throw new AppError('worker.job-missing', `The worker holds no job under ${jobId}.`, { jobId });
  }
}

async function readReceipt(settings, jobId) {
  try {
    return JSON.parse(await readFile(receiptFilePath(settings, jobId), 'utf8'));
  } catch {
    return null;
  }
}

async function writeReceipt(settings, jobId, value) {
  const filePath = receiptFilePath(settings, jobId);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, JSON.stringify(value), 'utf8');
  return value;
}

export async function purgeJob(settings, jobId) {
  await rm(jobFolderPath(settings, jobId), { recursive: true, force: true });
  return true;
}

export async function listJobFolders(settings = defaultSettings) {
  try {
    return await readdir(resolveDataPath(settings, settings.worker.jobsFolder));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function readPresence(settings, jobId, manifest) {
  const folder = jobFolderPath(settings, jobId);
  const present = [];
  const missing = [];
  for (const window of manifest.windows) {
    const filePath = path.join(folder, windowFilePathName(window.index));
    try {
      const info = await stat(filePath);
      if (info.size === window.byteLength) present.push(window.index);
      else missing.push(window.index);
    } catch {
      missing.push(window.index);
    }
  }
  return { present, missing, ready: missing.length === 0 };
}

function sendJson(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

async function readBody(request, limitBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limitBytes) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJsonBody(request, limitBytes = 262144) {
  const body = await readBody(request, limitBytes);
  if (body === null) return null;
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    return null;
  }
}

async function handleCreateJob(request, response, { settings }) {
  const manifest = await readJsonBody(request);
  if (manifest === null) {
    throw new AppError('worker.manifest-invalid', 'The manifest of the note is not readable.');
  }
  validateJobManifest(manifest);
  const folder = jobFolderPath(settings, manifest.jobId);
  await mkdir(folder, { recursive: true });
  await writeFile(manifestFilePath(settings, manifest.jobId), JSON.stringify(manifest), 'utf8');
  await rm(receiptFilePath(settings, manifest.jobId), { force: true });
  const presence = await readPresence(settings, manifest.jobId, manifest);
  sendJson(response, 200, { jobId: manifest.jobId, ...presence });
}

async function handleGetJob(response, { settings }, jobId) {
  const manifest = await readManifest(settings, jobId);
  const presence = await readPresence(settings, jobId, manifest);
  sendJson(response, 200, {
    jobId,
    digest: manifest.digest,
    windowCount: manifest.windowCount,
    ...presence,
  });
}

async function handlePutWindow(request, response, { settings }, jobId, indexText) {
  const index = Number(indexText);
  const manifest = await readManifest(settings, jobId);
  const window = manifest.windows.find((entry) => entry.index === index);
  if (!Number.isInteger(index) || !window) {
    throw new AppError('worker.window-unknown', `The job ${jobId} holds no window ${indexText}.`, { jobId, index: indexText });
  }
  const bytes = await readBody(request, settings.audio.maxFileSizeBytes);
  if (bytes === null) {
    throw new AppError('worker.window-mismatch', 'A window was larger than the configured limit.', { index });
  }
  if (bytes.length !== window.byteLength) {
    throw new AppError('worker.window-mismatch', 'A window does not hold the bytes that the manifest names.', {
      index,
      expected: window.byteLength,
      received: bytes.length,
    });
  }
  const target = path.join(jobFolderPath(settings, jobId), windowFilePathName(index));
  const partial = `${target}.part`;
  await writeFile(partial, bytes);
  await rename(partial, target);
  const presence = await readPresence(settings, jobId, manifest);
  sendJson(response, 200, { jobId, index, ...presence });
}

async function collectWindowEntries(settings, jobId, manifest) {
  const folder = jobFolderPath(settings, jobId);
  const windowEntries = [];
  for (const window of manifest.windows) {
    let bytes;
    try {
      bytes = await readFile(path.join(folder, windowFilePathName(window.index)));
    } catch {
      throw new AppError('worker.windows-missing', 'A window of the note did not reach the worker.', { index: window.index });
    }
    windowEntries.push({ window, bytes });
  }
  return windowEntries;
}

// The job folder is gone before the finish call answers, so a page that hears
// that the note finished can count on no scratch copy of the sound remaining.
async function handleComplete(response, { settings, segmentsForWindow }, jobId) {
  const receipt = await readReceipt(settings, jobId);
  if (receipt) {
    return sendJson(response, 200, { recordId: receipt.recordId, diagnostics: receipt.diagnostics, replayed: true });
  }
  const manifest = await readManifest(settings, jobId);
  let result = null;
  try {
    const windowEntries = await collectWindowEntries(settings, jobId, manifest);
    result = await runWindowPipeline({ manifest, windowEntries, settings, segmentsForWindow });
    await writeReceipt(settings, jobId, {
      jobId,
      recordId: result.record.id,
      diagnostics: result.record.diagnostics,
      recordedAt: manifest.recordedAt,
    });
  } finally {
    await purgeJob(settings, jobId);
  }
  return sendJson(response, 200, { recordId: result.record.id, diagnostics: result.record.diagnostics });
}

async function handleDeleteJob(response, { settings }, jobId) {
  await purgeJob(settings, jobId);
  sendJson(response, 200, { purged: true, jobId });
}

const statusByCode = new Map([
  ['worker.manifest-invalid', 400],
  ['worker.window-mismatch', 400],
  ['worker.window-unknown', 404],
  ['worker.job-missing', 404],
  ['worker.windows-missing', 409],
  ['worker.manifest-mismatch', 422],
]);

export function createWorkerHandler({ settings = defaultSettings, segmentsForWindow } = {}) {
  const context = { settings, segmentsForWindow };
  return async function handle(request, response) {
    try {
      const url = new URL(request.url ?? '/', `http://${settings.worker.host}`);
      const urlPath = url.pathname;
      if (request.method === 'GET' && urlPath === settings.worker.healthPath) {
        const jobs = await listJobFolders(settings);
        return sendJson(response, 200, {
          status: 'ready',
          service: 'transcription-worker',
          jobs: jobs.length,
          engine: readEnginePresence(settings),
        });
      }
      const parts = urlPath.split('/').filter(Boolean).map(decodeURIComponent);
      if (parts[0] === 'api' && parts[1] === 'worker' && parts[2] === 'jobs') {
        if (request.method === 'POST' && parts.length === 3) return await handleCreateJob(request, response, context);
        if (request.method === 'GET' && parts.length === 4) return await handleGetJob(response, context, requireJobId(parts[3]));
        if (request.method === 'DELETE' && parts.length === 4) return await handleDeleteJob(response, context, requireJobId(parts[3]));
        if (request.method === 'POST' && parts.length === 5 && parts[4] === 'complete') {
          return await handleComplete(response, context, requireJobId(parts[3]));
        }
        if (request.method === 'PUT' && parts.length === 6 && parts[4] === 'windows') {
          return await handlePutWindow(request, response, context, requireJobId(parts[3]), parts[5]);
        }
      }
      sendJson(response, 404, { error: 'The worker has no route for that path.', code: 'worker.route-missing' });
    } catch (error) {
      if (!(error instanceof AppError)) {
        sendJson(response, 500, { error: 'The speech worker could not answer the request.', code: 'worker.failed', keptFileName: null });
        return;
      }
      sendJson(response, statusByCode.get(error.code) ?? 422, {
        error: error.message,
        code: error.code,
        keptFileName: error.details?.keptFileName ?? null,
      });
    }
  };
}

export async function startWorkerServer({
  settings = defaultSettings,
  port = settings.worker.port,
  host = settings.worker.host,
  segmentsForWindow,
} = {}) {
  const server = createServer(createWorkerHandler({ settings, segmentsForWindow }));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  const address = server.address();
  return {
    server,
    host,
    port: address.port,
    url: `http://${host}:${address.port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
