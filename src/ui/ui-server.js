import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultSettings } from '../settings/config.js';
import { buildEntryViews } from './entry-view.js';
import { applyCheckIn, buildDayRows } from './timeline-view.js';
import { audioFilePath, findRecord, readCheckIns, readKeptClips, readRecords, recordFilePath, writeCheckIns } from './entry-store.js';
import { buildFavicon } from './icon-build.js';
import { captureUnfinishedSentence, workerUnreachableSentence } from './capture-view.js';
import { captureEntry, nameRecording } from './mock-core.js';

// The preview server serves the page, the modules that the page imports, and
// the records in the local data root. It holds no text rule and no arithmetic
// rule: the view models build what the page draws, and the page only draws it.

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pageAliases = new Map([['/', 'ui/index.html'], ['/styles.css', 'ui/styles.css'], ['/app.js', 'ui/app.js']]);
const contentTypes = new Map([
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.md', 'text/markdown; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
]);
const downloadContentTypes = new Map([
  ['markdown', 'text/markdown; charset=utf-8'],
  ['json', 'application/json; charset=utf-8'],
]);

function sendJson(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

function sendText(response, status, text, contentType) {
  response.writeHead(status, { 'Content-Type': contentType, 'Cache-Control': 'no-store' });
  response.end(text);
}

function sendNotFound(response) {
  sendJson(response, 404, { error: 'The requested path does not exist.' });
}

async function readJsonBody(request, limitBytes = 65536) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limitBytes) return null;
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  }
}

async function readBinaryBody(request, limitBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limitBytes) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function resolveSourcePath(urlPath) {
  const relative = pageAliases.get(urlPath) ?? (urlPath.startsWith('/src/') ? urlPath.slice('/src/'.length) : null);
  if (!relative) return null;
  const target = path.resolve(sourceRoot, relative);
  if (!target.startsWith(`${sourceRoot}${path.sep}`)) return null;
  return contentTypes.has(path.extname(target)) ? target : null;
}

async function sendSourceFile(response, urlPath) {
  const target = resolveSourcePath(urlPath);
  if (!target) return sendNotFound(response);
  try {
    sendText(response, 200, await readFile(target, 'utf8'), contentTypes.get(path.extname(target)));
  } catch {
    sendNotFound(response);
  }
}

async function buildPagePayload(settings, captured = null) {
  const records = await readRecords(settings);
  const checkIns = await readCheckIns(settings);
  return {
    captured,
    entries: buildEntryViews(records),
    days: buildDayRows({ records, checkIns, eventTags: settings.ui.eventTags }),
    eventTags: [...settings.ui.eventTags],
    readingWidthChars: settings.ui.readingWidthChars,
    elapsedTickMs: settings.ui.elapsedTickMs,
    keptClips: await readKeptClips(settings, records),
    client: {
      vault: settings.vault,
      windows: settings.windows,
      upload: settings.upload,
      workerPath: settings.worker.clientPath,
      minimumDurationMs: settings.audio.minimumDurationMs,
    },
  };
}

// A capture carries the recorded bytes of one note. An empty body, an oversized
// recording, and a step that stops before the note is finished each answer with
// one plain sentence, and the recording stays in the recordings folder when it
// reached the disk before the step stopped.
async function handleCapture(request, response, { settings, now }) {
  const bytes = await readBinaryBody(request, settings.audio.maxFileSizeBytes);
  if (bytes === null) return sendJson(response, 413, { error: captureUnfinishedSentence('audio.size-too-large') });
  if (bytes.length === 0) return sendJson(response, 400, { error: captureUnfinishedSentence('capture.empty-body') });
  const stamp = now();
  const fileName = nameRecording({ now: stamp, settings });
  try {
    const result = await captureEntry({ bytes, settings, now: stamp });
    return sendJson(response, 200, await buildPagePayload(settings, result.record.id));
  } catch (error) {
    const keptFileName = error?.code === 'capture.write-failed' ? null : fileName;
    return sendJson(response, 422, { error: captureUnfinishedSentence(error?.code, keptFileName), keptFileName });
  }
}

async function handleCheckIn(request, response, { settings, now }) {
  const body = await readJsonBody(request);
  const date = String(body?.date ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return sendJson(response, 400, { error: 'A check-in needs a date written as a year, a month, and a day.' });
  }
  const checkIns = applyCheckIn(await readCheckIns(settings), { ...body, date, updatedAt: now().toISOString() });
  await writeCheckIns(checkIns, settings);
  sendJson(response, 200, await buildPagePayload(settings));
}

async function sendDownload(response, settings, recordId, kind) {
  const filePath = recordFilePath(recordId, kind, settings);
  if (!filePath) return sendNotFound(response);
  try {
    const text = await readFile(filePath, 'utf8');
    response.writeHead(200, {
      'Content-Type': downloadContentTypes.get(kind),
      'Content-Disposition': `attachment; filename="${path.basename(filePath)}"`,
      'Cache-Control': 'no-store',
    });
    response.end(text);
  } catch {
    sendNotFound(response);
  }
}

async function sendAudio(response, settings, recordId) {
  const record = findRecord(await readRecords(settings), recordId);
  const filePath = audioFilePath(record, settings);
  if (!filePath) return sendNotFound(response);
  try {
    const info = await stat(filePath);
    const mimeType = settings.audio.formats[record.audio.format]?.mimeType ?? 'application/octet-stream';
    response.writeHead(200, { 'Content-Type': mimeType, 'Content-Length': info.size, 'Accept-Ranges': 'none' });
    createReadStream(filePath).on('error', () => response.destroy()).pipe(response);
  } catch {
    sendNotFound(response);
  }
}

// The worker listens on the loopback address alone, and the page reaches it
// through this server. The relay forwards the method, the body, and the answer
// of the worker as they are, and a worker that is gone answers with one plain
// sentence and the code that the page reads.
async function handleWorkerRelay(request, response, context, urlPath, search) {
  const method = request.method ?? 'GET';
  const carriesBody = method === 'POST' || method === 'PUT';
  const body = carriesBody ? await readBinaryBody(request, context.settings.audio.maxFileSizeBytes) : undefined;
  if (body === null) {
    return sendJson(response, 413, { error: captureUnfinishedSentence('audio.size-too-large'), code: 'audio.size-too-large' });
  }
  const headers = carriesBody ? { 'Content-Type': request.headers['content-type'] ?? 'application/octet-stream' } : {};
  let answer;
  try {
    answer = await fetch(new URL(`${urlPath}${search}`, context.workerUrl), { method, headers, body });
  } catch {
    return sendJson(response, 502, {
      error: workerUnreachableSentence(),
      code: 'worker.unreachable',
      keptFileName: null,
    });
  }
  const text = await answer.text();
  sendText(response, answer.status, text, answer.headers.get('content-type') ?? 'application/json; charset=utf-8');
}

export function createUiHandler({ settings = defaultSettings, now = () => new Date(), workerUrl } = {}) {
  let faviconMarkup = null;
  const context = {
    settings,
    now,
    workerUrl: workerUrl ?? `http://${settings.worker.host}:${settings.worker.port}`,
  };
  const clientPath = settings.worker.clientPath;
  return async function handle(request, response) {
    let parts = [];
    try {
      const url = new URL(request.url ?? '/', `http://${settings.ui.host}`);
      const urlPath = decodeURIComponent(url.pathname);
      parts = urlPath.split('/').filter(Boolean);
      if (request.method === 'POST' && urlPath === '/api/capture') return await handleCapture(request, response, context);
      if (request.method === 'POST' && urlPath === '/api/check-ins') return await handleCheckIn(request, response, context);
      if (request.method === 'GET' && urlPath === '/api/entries') return sendJson(response, 200, await buildPagePayload(settings));
      if (urlPath === clientPath || urlPath.startsWith(`${clientPath}/`)) {
        return await handleWorkerRelay(request, response, context, urlPath, url.search);
      }
      if (request.method === 'GET' && urlPath.startsWith('/api/download/')) return await sendDownload(response, settings, parts[2], parts[3]);
      if (request.method === 'GET' && urlPath.startsWith('/api/audio/')) return await sendAudio(response, settings, parts[2]);
      if (request.method === 'GET' && urlPath === '/favicon.svg') {
        faviconMarkup ??= (await buildFavicon({ settings })).markup;
        return sendText(response, 200, faviconMarkup, contentTypes.get('.svg'));
      }
      if (request.method === 'GET') return await sendSourceFile(response, urlPath);
      sendNotFound(response);
    } catch (error) {
      sendJson(response, 500, { error: error?.message ?? 'The preview server could not answer the request.' });
    }
  };
}

export async function startUiServer({
  settings = defaultSettings,
  port = settings.ui.port,
  host = settings.ui.host,
  now,
  workerUrl,
} = {}) {
  const server = createServer(createUiHandler({ settings, now, workerUrl }));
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
