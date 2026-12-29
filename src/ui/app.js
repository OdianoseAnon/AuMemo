// The page draws what the server sends and reports a press back to it. Every
// rule about how a note reads lives in the view models beside this file, and
// every sentence about a recording lives in the capture view, so the script
// holds no wording of its own beyond a status line.

import {
  captureSaveFailureSentence,
  captureStartFailureSentence,
  captureUnavailableSentence,
  encodeWavBytes,
  mixChannels,
  supportsCapture,
} from '/src/ui/capture-view.js';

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
  setStatus(captureUnavailableSentence());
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

async function postRecording(wavBytes) {
  let response;
  try {
    response = await fetch('/api/capture', {
      method: 'POST',
      headers: { 'Content-Type': 'audio/wav' },
      body: wavBytes,
    });
  } catch {
    throw new Error(captureSaveFailureSentence());
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error ?? captureSaveFailureSentence());
  return payload;
}

// The recorded sound becomes a wave file in the page, and the server keeps the
// clip in the recordings folder before any rule reads it.
async function receiveRecording(mimeType) {
  state.saving = true;
  stopTimer();
  const trigger = byId('record-trigger');
  trigger.disabled = true;
  try {
    const recording = new Blob(state.chunks, { type: mimeType });
    state.chunks = [];
    releaseStream();
    renderPage(await postRecording(await convertToWavBytes(recording)));
    setStatus('Saved the note. It sits at the top of the entries.');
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
  return details;
}

function renderEntry(entry) {
  const article = element('article', 'entry');
  article.dataset.entryId = entry.id;
  article.append(element('h2', 'entry-title', entry.title));
  article.append(element('p', 'entry-stamp tabular', `${entry.dateLabel} at ${entry.timeLabel}, ${entry.wordsLabel}`));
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

function renderPage(payload) {
  if (payload.readingWidthChars) {
    document.documentElement.style.setProperty('--reading-width', `${payload.readingWidthChars}ch`);
  }
  if (payload.elapsedTickMs) state.tickMs = payload.elapsedTickMs;
  renderEntries(payload.entries ?? []);
  renderDays(payload.days ?? []);
}

async function start() {
  byId('record-trigger').addEventListener('click', captureNote);
  byId('theme-toggle').addEventListener('click', toggleTheme);
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    if (state.theme === 'system') applyTheme('system');
  });
  applyTheme(readStoredTheme());
  try {
    renderPage(await requestJson('/api/entries'));
  } catch (error) {
    setStatus(error.message);
  }
  if (!canRecordHere()) showCaptureUnavailable();
}

start();
