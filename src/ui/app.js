// The page draws what the server sends and reports a press back to it. Every
// rule about how a note reads lives in the view models beside this file, and
// every sentence about a recording lives in the capture view, so the script
// holds no wording of its own beyond a status line.

import {
  buildEngineReadiness,
  captureSaveFailureSentence,
  captureStartFailureSentence,
  captureUnavailableSentence,
  clipDeletedSentence,
  clipMissingSentence,
  encodeWavBytes,
  mixChannels,
  noteFinishedSentence,
  noteVaultedSentence,
  noteWaitingSentence,
  supportsCapture,
  uploadProgressSentence,
  uploadRetrySentence,
  vaultVolatileSentence,
} from '/src/ui/capture-view.js';
import { digestBytes } from '/src/shared/content-digest.js';
import { buildClipRecord, createVault } from '/src/ui/vault.js';
import { buildClipRows, buildFolderRows } from '/src/ui/vault-view.js';
import { buildJobId, discardJob, planNoteUpload, uploadNote } from '/src/ui/worker-client.js';

const state = {
  tickMs: 100,
  recording: false,
  startedAt: 0,
  ticker: null,
  theme: 'system',
  recorder: null,
  stream: null,
  chunks: [],
  saving: false,
  sending: false,
  vault: null,
  client: null,
  keptClips: [],
  readinessSentence: '',
  firstRender: null,
};
const storedThemeKey = 'aumemo-theme';

function byId(id) {
  return document.getElementById(id);
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setStatus(text) {
  byId('capture-status').textContent = text;
}

function formatElapsed(milliseconds) {
  const tenths = Math.floor(Math.max(0, milliseconds) / 100);
  const minutes = String(Math.floor(tenths / 600)).padStart(2, '0');
  const seconds = String(Math.floor((tenths % 600) / 10)).padStart(2, '0');
  return `${minutes}:${seconds}.${tenths % 10}`;
}

function renderTimer(milliseconds) {
  const timer = byId('elapsed-timer');
  timer.textContent = formatElapsed(milliseconds);
  timer.setAttribute('datetime', `PT${(milliseconds / 1000).toFixed(1)}S`);
}

async function requestJson(url, body) {
  const options = body === undefined
    ? {}
    : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  const response = await fetch(url, options);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error ?? 'The page could not reach the local preview.');
  return payload;
}

function readStoredTheme() {
  try {
    const stored = window.localStorage.getItem(storedThemeKey);
    return stored === 'light' || stored === 'dark' ? stored : 'system';
  } catch {
    return 'system';
  }
}

function applyTheme(name) {
  const button = byId('theme-toggle');
  state.theme = name;
  if (name === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', name);
  const current = name === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : name;
  const shown = current === 'system' ? 'light' : current;
  button.dataset.current = shown;
  button.textContent = shown === 'dark' ? 'Use light colours' : 'Use dark colours';
}

function toggleTheme() {
  const next = byId('theme-toggle').dataset.current === 'dark' ? 'light' : 'dark';
  try {
    window.localStorage.setItem(storedThemeKey, next);
  } catch {
    // A browser that refuses storage still keeps the choice for this visit.
  }
  applyTheme(next);
}

function startTimer() {
  state.recording = true;
  state.startedAt = performance.now();
  document.body.dataset.recording = 'true';
  const trigger = byId('record-trigger');
  trigger.setAttribute('aria-pressed', 'true');
  trigger.textContent = 'Stop the note';
  renderTimer(0);
  state.ticker = window.setInterval(() => renderTimer(performance.now() - state.startedAt), state.tickMs);
}

function stopTimer() {
  state.recording = false;
  window.clearInterval(state.ticker);
  state.ticker = null;
  document.body.dataset.recording = 'false';
  const trigger = byId('record-trigger');
  trigger.setAttribute('aria-pressed', 'false');
  trigger.textContent = 'Record a note';
}

function canRecordHere() {
  return supportsCapture({
    hasRecorder: typeof window.MediaRecorder === 'function',
    hasDeviceAccess: typeof navigator.mediaDevices?.getUserMedia === 'function',
  });
}

function showCaptureUnavailable() {
  const trigger = byId('record-trigger');
  trigger.disabled = true;
  trigger.setAttribute('aria-disabled', 'true');
  const unavailable = captureUnavailableSentence();
  setStatus(state.readinessSentence ? `${state.readinessSentence} ${unavailable}` : unavailable);
}

function releaseStream() {
  for (const track of state.stream?.getTracks() ?? []) track.stop();
  state.stream = null;
}

async function beginCapture() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  state.stream = stream;
  state.chunks = [];
  const recorder = new MediaRecorder(stream);
  recorder.addEventListener('dataavailable', (event) => {
    if (event.data.size > 0) state.chunks.push(event.data);
  });
  recorder.addEventListener('stop', () => receiveRecording(recorder.mimeType));
  state.recorder = recorder;
  recorder.start();
  startTimer();
  setStatus('Recording the note.');
}

// One press starts the recorder and the next press stops it, so the person
// decides where the note ends and the page says what is happening meanwhile.
async function captureNote() {
  if (state.saving) return;
  if (state.recording) {
    setStatus('Saving the note.');
    if (state.recorder?.state === 'recording') state.recorder.stop();
    return;
  }
  if (!canRecordHere()) return showCaptureUnavailable();
  try {
    await beginCapture();
  } catch {
    stopTimer();
    releaseStream();
    state.recorder = null;
    setStatus(captureStartFailureSentence());
  }
}

async function convertToWavBytes(recording) {
  try {
    const recorded = new Uint8Array(await recording.arrayBuffer());
    const SoundContext = window.AudioContext ?? window.webkitAudioContext;
    const audioContext = new SoundContext();
    try {
      const decoded = await audioContext.decodeAudioData(recorded.buffer);
      const channels = Array.from({ length: decoded.numberOfChannels }, (unused, index) => decoded.getChannelData(index));
      return encodeWavBytes(mixChannels(channels), decoded.sampleRate);
    } finally {
      await audioContext.close();
    }
  } catch {
    throw new Error(captureSaveFailureSentence());
  }
}

async function refreshVaultList() {
  const section = byId('vault-section');
  const list = byId('vault-list');
  if (!state.vault) {
    section.hidden = true;
    list.replaceChildren();
    return;
  }
  const clips = await state.vault.listClips();
  const rows = buildClipRows(clips);
  const folderRows = buildFolderRows(state.keptClips, clips);
  list.replaceChildren(...rows.map(renderClipRow), ...folderRows.map(renderFolderRow));
  section.hidden = rows.length === 0 && folderRows.length === 0;
}

function renderClipRow(row) {
  const item = element('article', 'vault-row');
  item.dataset.clipDigest = row.digest;
  item.append(element('h3', 'vault-time tabular', row.timeLabel));
  item.append(element('p', 'vault-status', row.statusLabel));
  item.append(element('p', 'vault-detail', row.detail));
  const actions = element('div', 'entry-actions');
  for (const action of row.actions) {
    const button = element('button', 'control-quiet', action.label);
    button.type = 'button';
    button.dataset.clipAction = action.id;
    button.addEventListener('click', () => pressClipAction(row.digest, action.id));
    actions.append(button);
  }
  item.append(actions);
  return item;
}

function renderFolderRow(row) {
  const item = element('article', 'vault-row');
  item.dataset.keptClip = row.fileName;
  item.append(element('p', 'vault-detail', row.detail));
  return item;
}

async function pressClipAction(digest, action) {
  if (state.sending) return;
  if (action === 'delete') {
    await state.vault.deleteClip(digest);
    setStatus(clipDeletedSentence());
    await refreshVaultList();
    return;
  }
  const clip = await state.vault.readClip(digest);
  if (!clip) {
    setStatus(clipMissingSentence());
    await refreshVaultList();
    return;
  }
  await sendClip(clip);
}

// The sound of the note leaves the page in the windows that the plan cut, and
// the page holds the clip in the vault until the record answers or the person
// deletes it, so a failed or closed worker never loses the note.
async function sendClip(clip) {
  if (state.sending || !state.client) return;
  state.sending = true;
  const jobId = buildJobId({ digest: clip.digest, recordedAt: clip.recordedAt });
  try {
    const planned = planNoteUpload({
      bytes: clip.bytes,
      digest: clip.digest,
      recordedAt: clip.recordedAt,
      jobId,
      keepFileName: clip.keptFileName,
      windows: state.client.windows,
      minimumDurationMs: state.client.minimumDurationMs,
    });
    const result = await uploadNote({
      manifest: planned.manifest,
      windowBytes: planned.windowBytes,
      jobsPath: state.client.workerPath,
      upload: state.client.upload,
      onProgress: ({ windowIndex, windowCount }) => setStatus(uploadProgressSentence(windowIndex + 1, windowCount)),
      onRetry: ({ attempt, maxAttempts }) => setStatus(uploadRetrySentence(attempt, maxAttempts)),
    });
    await state.vault.updateClip(clip.digest, {
      status: 'done',
      recordId: result.recordId,
      reason: null,
      durationMs: planned.plan.durationMs,
      windowCount: planned.windowBytes.length,
    });
    setStatus(noteFinishedSentence(result?.diagnostics?.engineName));
    renderPage(await requestJson('/api/entries'));
  } catch (error) {
    const code = error?.code ?? 'worker.failed';
    const keptFileName = error?.keptFileName ?? clip.keptFileName ?? null;
    await discardJob({ jobId, jobsPath: state.client.workerPath });
    await state.vault.updateClip(clip.digest, {
      status: 'pending',
      reason: code,
      keptFileName,
      attempts: (clip.attempts ?? 0) + 1,
    });
    setStatus(noteWaitingSentence(code, keptFileName));
  } finally {
    state.sending = false;
    await refreshVaultList();
  }
}

async function keepAndSendNote(bytes) {
  if (!state.vault && state.firstRender) await state.firstRender;
  if (!state.vault) throw new Error(captureSaveFailureSentence());
  const recordedAt = new Date().toISOString();
  const { digest } = await digestBytes(bytes);
  await state.vault.saveClip(buildClipRecord({ digest, bytes, recordedAt }));
  setStatus(noteVaultedSentence());
  await refreshVaultList();
  const clip = await state.vault.readClip(digest);
  if (clip) await sendClip(clip);
}

// The recorded sound becomes a wave file in the page, the vault keeps the whole
// clip before anything leaves the page, and the worker turns it into a record.
async function receiveRecording(mimeType) {
  state.saving = true;
  stopTimer();
  const trigger = byId('record-trigger');
  trigger.disabled = true;
  try {
    const recording = new Blob(state.chunks, { type: mimeType });
    state.chunks = [];
    releaseStream();
    await keepAndSendNote(await convertToWavBytes(recording));
  } catch (error) {
    setStatus(error.message);
  } finally {
    state.saving = false;
    state.recorder = null;
    trigger.disabled = !canRecordHere();
  }
}

function renderFindings(findings) {
  const block = element('div', 'finding-list');
  if (findings.length === 0) {
    block.append(element('p', 'empty-note', 'No line of this note was flagged.'));
    return block;
  }
  for (const finding of findings) {
    const row = element('p', 'finding');
    row.append(element('span', 'finding-label', finding.severityLabel));
    row.append(document.createTextNode(finding.message));
    block.append(row);
  }
  return block;
}

function renderDetails(entry) {
  const details = element('details', 'entry-details');
  details.append(element('summary', 'details-summary', 'Source and edits'));
  const player = document.createElement('audio');
  player.className = 'audio-player';
  player.controls = true;
  player.preload = 'none';
  player.src = `/api/audio/${encodeURIComponent(entry.id)}`;
  details.append(player);
  details.append(element('h3', 'details-title', 'Original transcript'));
  details.append(element('p', 'segment', entry.details.rawText || 'The engine returned no words.'));
  if (entry.details.segments.length > 1) {
    details.append(element('h3', 'details-title', 'Segments'));
    for (const segment of entry.details.segments) {
      const row = element('p', 'segment');
      row.append(element('span', 'segment-at tabular', segment.at));
      row.append(document.createTextNode(segment.text));
      details.append(row);
    }
  }
  details.append(element('h3', 'details-title', 'Flagged lines'));
  details.append(renderFindings(entry.details.findings));
  details.append(element('h3', 'details-title', 'Audio facts'));
  const facts = element('dl', 'facts');
  for (const fact of entry.details.facts) {
    facts.append(element('dt', 'fact-label', fact.label));
    facts.append(element('dd', 'fact-value tabular', fact.value));
  }
  details.append(facts);
  details.append(element('h3', 'details-title', 'Pipeline notes'));
  const notes = element('dl', 'facts');
  for (const fact of entry.details.diagnostics ?? []) {
    notes.append(element('dt', 'fact-label', fact.label));
    notes.append(element('dd', 'fact-value tabular', fact.value));
  }
  details.append(notes);
  return details;
}

function renderEngineStatus(status) {
  const line = element('p', 'entry-engine');
  line.dataset.engineKind = status.kind;
  line.append(element('span', 'entry-engine-label', `${status.label}.`));
  line.append(document.createTextNode(' '));
  line.append(element('span', 'entry-engine-detail', status.detail));
  return line;
}

function renderEntry(entry) {
  const article = element('article', 'entry');
  article.dataset.entryId = entry.id;
  article.append(element('h2', 'entry-title', entry.title));
  article.append(element('p', 'entry-stamp tabular', `${entry.dateLabel} at ${entry.timeLabel}, ${entry.wordsLabel}`));
  article.append(renderEngineStatus(entry.engineStatus));
  if (entry.preface) article.append(element('p', 'entry-preface', entry.preface));
  const transcript = element('div', 'transcript');
  if (entry.emptyText) transcript.append(element('p', 'empty-note', 'This note holds no words.'));
  for (const line of entry.lines) {
    const paragraph = element('p', line.flagged ? 'line flagged' : 'line');
    if (line.flagged) paragraph.append(element('span', 'flag-label', 'Flagged'));
    paragraph.append(document.createTextNode(line.text));
    transcript.append(paragraph);
  }
  article.append(transcript);
  const actions = element('div', 'entry-actions');
  for (const download of entry.downloads) {
    const link = element('a', 'control-quiet', download.label);
    link.href = download.href;
    link.setAttribute('download', '');
    link.dataset.download = download.kind;
    actions.append(link);
  }
  article.append(actions);
  article.append(renderDetails(entry));
  return article;
}

function renderEntries(entries) {
  const list = byId('entry-list');
  list.replaceChildren(...entries.map(renderEntry));
  byId('entry-empty').hidden = entries.length > 0;
}

function renderDay(day) {
  const section = element('section', 'day');
  section.dataset.date = day.date;
  section.append(element('h3', 'day-date tabular', day.date));
  if (day.entries.length > 0) {
    const list = element('ul', 'day-entries');
    for (const item of day.entries) {
      const row = element('li', 'day-entry');
      row.append(element('span', 'day-time tabular', item.timeLabel));
      row.append(document.createTextNode(item.title));
      list.append(row);
    }
    section.append(list);
  }
  const form = element('div', 'checkin');
  const note = document.createElement('textarea');
  note.className = 'checkin-note';
  note.rows = 2;
  note.value = day.checkIn.note;
  note.placeholder = 'Write a check-in note if you want one.';
  note.setAttribute('aria-label', `Check-in note for ${day.date}`);
  form.append(note);
  const tags = element('div', 'checkin-tags');
  for (const tag of day.tagButtons) {
    const button = element('button', 'tag', tag.label);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(tag.active));
    button.addEventListener('click', () => {
      button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'));
    });
    tags.append(button);
  }
  form.append(tags);
  const save = element('button', 'control-quiet checkin-save', 'Save check-in');
  save.type = 'button';
  save.addEventListener('click', () => saveCheckIn(day.date, note.value, tags));
  form.append(save);
  section.append(form);
  return section;
}

async function saveCheckIn(date, note, tags) {
  const chosen = [...tags.querySelectorAll('button[aria-pressed="true"]')].map((button) => button.textContent);
  try {
    const payload = await requestJson('/api/check-ins', { date, note, tags: chosen });
    renderPage(payload);
    byId('timeline-status').textContent = `Saved the check-in for ${date}.`;
  } catch (error) {
    byId('timeline-status').textContent = error.message;
  }
}

function renderDays(days) {
  const list = byId('day-list');
  list.replaceChildren(...days.map(renderDay));
  byId('day-empty').hidden = days.length > 0;
}

// The payload carries the client settings and the clips that wait in the
// recordings folder, so the page opens the vault once and keeps the list of
// folder clips beside the entries.
function rememberClient(payload) {
  if (payload.client) state.client = payload.client;
  state.keptClips = payload.keptClips ?? state.keptClips;
  if (!state.vault && state.client?.vault) {
    state.vault = createVault({ vault: state.client.vault });
    state.vault.isDurable().then((durable) => {
      if (!durable) setStatus(vaultVolatileSentence());
    }).catch(() => {});
  }
}

function renderPage(payload) {
  if (payload.readingWidthChars) {
    document.documentElement.style.setProperty('--reading-width', `${payload.readingWidthChars}ch`);
  }
  if (payload.elapsedTickMs) state.tickMs = payload.elapsedTickMs;
  rememberClient(payload);
  renderEntries(payload.entries ?? []);
  renderDays(payload.days ?? []);
  refreshVaultList().catch(() => {});
}

function showEngineReadiness(presence) {
  const readiness = buildEngineReadiness(presence);
  state.readinessSentence = readiness.sentence;
  setStatus(readiness.sentence);
}

// The first payload opens the vault and draws the page, welcomes the person
// with the engine that will answer, and marks the body ready once it lands, so
// a browser check never counts entries early.
async function renderFirstPayload() {
  try {
    const payload = await requestJson('/api/entries');
    renderPage(payload);
    showEngineReadiness(payload.engine);
  } catch (error) {
    setStatus(error.message);
  }
  document.body.dataset.ready = 'true';
  if (!canRecordHere()) showCaptureUnavailable();
}

async function start() {
  byId('record-trigger').addEventListener('click', captureNote);
  byId('theme-toggle').addEventListener('click', toggleTheme);
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    if (state.theme === 'system') applyTheme('system');
  });
  applyTheme(readStoredTheme());
  state.firstRender = renderFirstPayload();
  await state.firstRender;
}

start();
