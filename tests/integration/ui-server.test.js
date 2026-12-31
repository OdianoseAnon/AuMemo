import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { defaultSettings, loadSettings } from '../../src/settings/config.js';
import { startUiServer } from '../../src/ui/ui-server.js';
import { buildWavFile } from '../fixtures/audio-fixtures.js';

function postCapture(baseUrl, bytes = buildWavFile()) {
  return fetch(`${baseUrl}/api/capture`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: bytes });
}

async function withServer(run, { now, overrides } = {}) {
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'aumemo-ui-'));
  const settings = loadSettings({ dataRoot, modelRoot: path.join(dataRoot, 'models'), ...overrides });
  const started = await startUiServer({ settings, port: 0, now });
  try {
    await run({ settings, baseUrl: started.url, dataRoot });
  } finally {
    await started.close();
    await rm(dataRoot, { recursive: true, force: true });
  }
}

test('the preview server serves the page with its icon, its script, and its modules', async () => {
  await withServer(async ({ baseUrl }) => {
    const page = await fetch(`${baseUrl}/`);
    assert.equal(page.status, 200);
    const markup = await page.text();
    assert.match(markup, /id="record-trigger"/);
    assert.match(markup, /id="elapsed-timer"/);
    assert.match(markup, /href="\/favicon.svg"/);
    const icon = await fetch(`${baseUrl}/favicon.svg`);
    assert.equal(icon.status, 200);
    assert.match(await icon.text(), /<svg width="32" height="32"/);
    assert.equal((await fetch(`${baseUrl}/styles.css`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/app.js`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/src/ui/entry-view.js`)).status, 200);
  });
});

test('the server refuses a path that leaves the source folder', async () => {
  await withServer(async ({ baseUrl }) => {
    assert.equal((await fetch(`${baseUrl}/package.json`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/src/../../package.json`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/src/settings/secret.txt`)).status, 404);
  });
});

test('the entries payload carries the engine presence flags and refreshes them on each request', async () => {
  const missingRuntime = path.join(os.tmpdir(), 'aumemo-missing-speech-runtime-23');
  await withServer(async ({ settings, baseUrl }) => {
    const absent = { name: settings.transcription.local.name, modelWeightsPresent: false, runtimePresent: false };
    const empty = await (await fetch(`${baseUrl}/api/entries`)).json();
    assert.deepEqual(empty.engine, absent);
    await mkdir(settings.modelRoot, { recursive: true });
    await writeFile(
      path.join(settings.modelRoot, defaultSettings.transcription.local.modelFileName),
      'stand in weights',
    );
    const weighted = await (await fetch(`${baseUrl}/api/entries`)).json();
    assert.deepEqual(weighted.engine, {
      name: settings.transcription.local.name,
      modelWeightsPresent: true,
      runtimePresent: false,
    });
  }, { overrides: { transcription: { local: { runtime: missingRuntime } } } });
});

test('the capture step turns a posted recording into an exported record', async () => {
  await withServer(async ({ settings, baseUrl }) => {
    const response = await postCapture(baseUrl);
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.entries.length, 1);
    assert.equal(payload.entries[0].id, payload.captured);
    assert.equal(payload.entries[0].title, 'Bank call mortgage need');
    assert.equal(payload.days.length, 1);
    assert.equal(payload.days[0].entries[0].title, 'Bank call mortgage need');
    const recordId = payload.entries[0].id;
    const text = await readFile(path.join(settings.dataRoot, 'records', `${recordId}.json`), 'utf8');
    assert.equal(JSON.parse(text).id, recordId);
    const clips = await readdir(path.join(settings.dataRoot, 'recordings'));
    assert.equal(clips.length, 1);
    assert.match(clips[0], /^note-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.wav$/);
    assert.equal((await readFile(path.join(settings.dataRoot, 'recordings', clips[0]))).length, buildWavFile().length);
  });
});

test('a download link returns the exported file as an attachment', async () => {
  await withServer(async ({ baseUrl }) => {
    const capture = await (await postCapture(baseUrl)).json();
    const recordId = capture.captured;
    const markdown = await fetch(`${baseUrl}/api/download/${recordId}/markdown`);
    assert.equal(markdown.status, 200);
    assert.equal(markdown.headers.get('content-disposition'), `attachment; filename="${recordId}.md"`);
    assert.match(await markdown.text(), /Bank call mortgage need/);
    const json = await fetch(`${baseUrl}/api/download/${recordId}/json`);
    assert.equal(json.headers.get('content-type'), 'application/json; charset=utf-8');
    assert.equal(JSON.parse(await json.text()).id, recordId);
    assert.equal((await fetch(`${baseUrl}/api/download/${recordId}/notes`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/api/download/record-missing/markdown`)).status, 404);
  });
});

test('the audio route sends the clip that the record points at', async () => {
  await withServer(async ({ baseUrl }) => {
    const capture = await (await postCapture(baseUrl)).json();
    const audio = await fetch(`${baseUrl}/api/audio/${capture.captured}`);
    assert.equal(audio.status, 200);
    assert.equal(audio.headers.get('content-type'), 'audio/wav');
    const bytes = Buffer.from(await audio.arrayBuffer());
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
    assert.equal((await fetch(`${baseUrl}/api/audio/record-missing`)).status, 404);
  });
});

test('a check-in is saved and read back with its pressed tags', async () => {
  await withServer(async ({ baseUrl }) => {
    const capture = await (await postCapture(baseUrl)).json();
    const date = capture.days[0].date;
    const saved = await fetch(`${baseUrl}/api/check-ins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date, note: 'Slept late and ate well.', tags: ['Meal'] }),
    });
    assert.equal(saved.status, 200);
    const payload = await saved.json();
    assert.equal(payload.days[0].checkIn.note, 'Slept late and ate well.');
    assert.deepEqual(payload.days[0].checkIn.tags, ['Meal']);
    assert.deepEqual(payload.days[0].tagButtons.filter((tag) => tag.active).map((tag) => tag.label), ['Meal']);
    const reread = await (await fetch(`${baseUrl}/api/entries`)).json();
    assert.equal(reread.days[0].checkIn.note, 'Slept late and ate well.');
    const rejected = await fetch(`${baseUrl}/api/check-ins`, { method: 'POST', body: JSON.stringify({ date: 'soon' }) });
    assert.equal(rejected.status, 400);
  });
});

test('a capture that carries no sound answers with one plain sentence', async () => {
  await withServer(async ({ baseUrl }) => {
    const response = await fetch(`${baseUrl}/api/capture`, { method: 'POST' });
    assert.equal(response.status, 400);
    const payload = await response.json();
    assert.match(payload.error, /A note needs recorded sound/);
    assert.equal(payload.keptFileName, undefined);
    const entries = await (await fetch(`${baseUrl}/api/entries`)).json();
    assert.equal(entries.entries.length, 0);
  });
});

test('a recording shorter than the shortest note stays kept and answers with a plain sentence', async () => {
  await withServer(async ({ settings, baseUrl }) => {
    const recording = buildWavFile({ dataSizeBytes: 1600 });
    const response = await postCapture(baseUrl, recording);
    assert.equal(response.status, 422);
    const payload = await response.json();
    assert.match(payload.error, /shorter than the shortest note/);
    assert.ok(payload.error.includes(payload.keptFileName));
    const kept = await readFile(path.join(settings.dataRoot, 'recordings', payload.keptFileName));
    assert.equal(kept.length, recording.length);
    const entries = await (await fetch(`${baseUrl}/api/entries`)).json();
    assert.equal(entries.entries.length, 0);
  });
});

test('two notes captured in the same millisecond both reach the entry list', async () => {
  const frozen = () => new Date('2026-12-27T09:15:00.000Z');
  await withServer(async ({ settings, baseUrl }) => {
    const first = await (await postCapture(baseUrl)).json();
    const second = await (await postCapture(baseUrl)).json();
    assert.equal(first.entries.length, 1);
    assert.equal(second.entries.length, 2);
    assert.deepEqual(second.entries.map((entry) => entry.id).sort(), [
      'record-2026-12-27T09-15-00-000Z',
      'record-2026-12-27T09-15-00-001Z',
    ]);
    assert.deepEqual((await readdir(path.join(settings.dataRoot, 'recordings'))).sort(), [
      'note-2026-12-27T09-15-00-000Z.wav',
      'note-2026-12-27T09-15-00-001Z.wav',
    ]);
  }, { now: frozen });
});
