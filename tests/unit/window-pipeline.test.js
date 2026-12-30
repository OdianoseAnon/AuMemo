import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sampleSegments } from '../../src/ui/mock-core.js';
import { modelWeightsPath } from '../../src/audio/local-speech-engine.js';
import { buildJobManifest, createWindowPlan, sliceWindowBytes, windowFilePathName } from '../../src/audio/window-plan.js';
import { loadSettings, resolveDataPath } from '../../src/settings/config.js';
import { digestBytes } from '../../src/shared/content-digest.js';
import { runWindowPipeline } from '../../src/worker/window-pipeline.js';
import { buildWavFile } from '../fixtures/audio-fixtures.js';

// The pipeline tests drive one windowed note through the worker step without a
// server, so the engine choice and the recording that a stopped step keeps are
// read from one result. Every test reads its model weights from its own data
// root, so no check picks up the weights on the machine that runs it.

const recordedAt = '2026-12-27T09:15:00.000Z';
const jobId = 'note-20261227T091500000Z-pipeline';
const scriptedText = 'I need to call the bank about the mortgage tomorrow. The rate letter arrived and the deadline is Friday.';
const stubRuntime = fileURLToPath(new URL('../fixtures/stub-speech-runtime.js', import.meta.url));

async function withPipeline(run, { runtimeArguments = [] } = {}) {
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'aumemo-pipeline-'));
  const settings = loadSettings({
    dataRoot,
    modelRoot: path.join(dataRoot, 'models'),
    transcription: { local: { runtime: process.execPath, runtimeArguments: [stubRuntime, ...runtimeArguments] } },
  });
  try {
    await run(settings);
  } finally {
    await rm(dataRoot, { recursive: true, force: true });
  }
}

async function placeModelWeights(settings) {
  await mkdir(settings.modelRoot, { recursive: true });
  await writeFile(modelWeightsPath(settings), 'stand in weights');
}

// The window files land in the job folder the way the worker server stores
// them, and the local engine reads the same path that the job holds.
async function runNote({ settings, bytes, segmentsForWindow }) {
  const { digest } = await digestBytes(bytes);
  const plan = createWindowPlan(bytes, {
    sizeMs: settings.windows.sizeMs,
    overlapMs: settings.windows.overlapMs,
    minimumDurationMs: settings.audio.minimumDurationMs,
  });
  const folder = resolveDataPath(settings, settings.worker.jobsFolder, jobId);
  await mkdir(folder, { recursive: true });
  const windowEntries = [];
  for (const window of plan.windows) {
    const windowBytes = sliceWindowBytes(bytes, window, plan.info);
    await writeFile(path.join(folder, windowFilePathName(window.index)), windowBytes);
    windowEntries.push({ window, bytes: windowBytes });
  }
  const manifest = buildJobManifest({ plan, digest, jobId, recordedAt });
  const options = { manifest, windowEntries, settings };
  if (segmentsForWindow) options.segmentsForWindow = segmentsForWindow;
  return runWindowPipeline(options);
}

test('the worker reads every window through the local speech runtime while the model file sits in place', async () => {
  await withPipeline(async (settings) => {
    await placeModelWeights(settings);
    const bytes = buildWavFile({ dataSizeBytes: 1440000 });
    const result = await runNote({ settings, bytes });
    assert.equal(result.record.transcript.engineName, 'local-speech');
    assert.equal(result.record.diagnostics.engineName, 'local-speech');
    assert.equal(result.record.audio.windowCount, 3);
    assert.equal(result.record.transcript.seam.windowCount, 3);
    assert.equal(result.record.transcript.segments.length, 6);
    assert.equal(result.record.events[1].details.engineName, 'local-speech');
    assert.deepEqual(await readdir(path.join(settings.dataRoot, 'transcripts')), []);
  });
});

test('the worker falls back to the scripted engine when the configured model file is absent', async () => {
  await withPipeline(async (settings) => {
    const result = await runNote({ settings, bytes: buildWavFile(), segmentsForWindow: () => sampleSegments() });
    assert.equal(result.record.transcript.engineName, 'scripted-worker');
    assert.equal(result.record.diagnostics.engineName, 'scripted-worker');
    assert.equal(result.record.transcript.text, scriptedText);
    assert.equal(result.record.transcript.segments.length, 2);
    assert.equal(result.record.events[1].details.engineName, 'scripted-worker');
  });
});

test('a model folder that holds another file keeps the scripted worker engine', async () => {
  await withPipeline(async (settings) => {
    await mkdir(settings.modelRoot, { recursive: true });
    await writeFile(path.join(settings.modelRoot, 'ggml-tiny.en.bin'), 'another model');
    const result = await runNote({ settings, bytes: buildWavFile() });
    assert.equal(result.record.transcript.engineName, 'scripted-worker');
    assert.equal(result.record.transcript.text, scriptedText);
  });
});

test('the scripted worker engine keeps a window without a script silent', async () => {
  await withPipeline(async (settings) => {
    const result = await runNote({ settings, bytes: buildWavFile({ dataSizeBytes: 1440000 }) });
    assert.equal(result.record.transcript.engineName, 'scripted-worker');
    assert.deepEqual(result.record.transcript.seam, { windowCount: 3, trimmedCount: 0, keepBothCount: 0 });
    assert.equal(result.record.transcript.segments.length, 2);
    assert.equal(result.record.audio.windowCount, 3);
  });
});

test('a local runtime that stops on a later window keeps the recording and names it on the failure', async () => {
  await withPipeline(async (settings) => {
    await placeModelWeights(settings);
    const bytes = buildWavFile({ dataSizeBytes: 1440000 });
    const error = await runNote({ settings, bytes }).catch((reason) => reason);
    assert.equal(error.code, 'transcription.runtime-failed');
    assert.match(error.details.keptFileName, /^note-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.wav$/);
    const clips = await readdir(path.join(settings.dataRoot, 'recordings'));
    assert.deepEqual(clips, [error.details.keptFileName]);
    assert.equal(Buffer.compare(await readFile(path.join(settings.dataRoot, 'recordings', clips[0])), bytes), 0);
    assert.deepEqual(await readdir(path.join(settings.dataRoot, 'transcripts')), []);
    await assert.rejects(() => readdir(path.join(settings.dataRoot, 'records')), { code: 'ENOENT' });
  }, { runtimeArguments: ['--stub-fail-on-second-window'] });
});

test('a local transcript below the confidence threshold keeps the recording and stops the note', async () => {
  await withPipeline(async (settings) => {
    await placeModelWeights(settings);
    const bytes = buildWavFile();
    const error = await runNote({ settings, bytes }).catch((reason) => reason);
    assert.equal(error.code, 'transcription.below-threshold');
    assert.match(error.details.keptFileName, /^note-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.wav$/);
    const clips = await readdir(path.join(settings.dataRoot, 'recordings'));
    assert.deepEqual(clips, [error.details.keptFileName]);
    assert.deepEqual(await readdir(path.join(settings.dataRoot, 'transcripts')), []);
    await assert.rejects(() => readdir(path.join(settings.dataRoot, 'records')), { code: 'ENOENT' });
  }, { runtimeArguments: ['--stub-unclear-words'] });
});

