import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultSettings } from '../../src/settings/config.js';
import { AppError } from '../../src/shared/app-error.js';
import {
  assembleWindowBytes,
  buildJobManifest,
  createWindowPlan,
  readWavInfo,
  sliceWindowBytes,
  validateJobManifest,
  windowFilePathName,
} from '../../src/audio/window-plan.js';
import { buildWavFile } from '../fixtures/audio-fixtures.js';

// The window plan cuts one wave file into overlapping pieces that each read as a
// wave file of their own, and the pieces rebuild the exact bytes that the plan
// read, so no frame of the note is lost or repeated at a seam.

const settings = defaultSettings;
const planOptions = {
  sizeMs: settings.windows.sizeMs,
  overlapMs: settings.windows.overlapMs,
  minimumDurationMs: settings.audio.minimumDurationMs,
};

function planFor(dataSizeBytes) {
  const bytes = new Uint8Array(buildWavFile({ dataSizeBytes }));
  return { bytes, plan: createWindowPlan(bytes, planOptions) };
}

test('a short note stays in one window that holds every frame', () => {
  const { plan } = planFor(32000);
  assert.equal(plan.windows.length, 1);
  const [only] = plan.windows;
  assert.equal(only.index, 0);
  assert.equal(only.pcmStartByte, 0);
  assert.equal(only.pcmEndByte, 32000);
  assert.equal(only.keepFromPcmByte, 0);
  assert.equal(only.keepToPcmByte, 32000);
  assert.equal(only.byteLength, 44 + 32000);
  assert.equal(plan.durationMs, 1000);
});

test('a long note splits into windows that overlap by the configured span', () => {
  const { plan } = planFor(1440000);
  assert.equal(plan.windows.length, 3);
  assert.deepEqual(plan.windows.map((window) => [window.pcmStartByte, window.pcmEndByte]), [
    [0, 640000],
    [576000, 1216000],
    [1152000, 1440000],
  ]);
  assert.deepEqual(plan.windows.map((window) => [window.keepFromPcmByte, window.keepToPcmByte]), [
    [0, 640000],
    [640000, 1216000],
    [1216000, 1440000],
  ]);
  assert.equal(plan.windows[1].startMs, 18000);
  assert.equal(plan.windows[1].endMs, 38000);
});

test('a tail shorter than the shortest note joins the window before it', () => {
  const { plan } = planFor(640000 + 1000);
  assert.equal(plan.windows.length, 1);
  assert.equal(plan.windows[0].pcmEndByte, 641000);
});

test('each window carries its own header and the whole note reads back from them', () => {
  const { bytes, plan } = planFor(1440000);
  const entries = plan.windows.map((window) => ({
    window,
    bytes: sliceWindowBytes(bytes, window, plan.info),
  }));
  for (const entry of entries) {
    assert.equal(entry.bytes.length, entry.window.byteLength);
    const info = readWavInfo(entry.bytes);
    assert.equal(info.sampleRateHz, 16000);
    assert.equal(info.dataSize, entry.window.pcmEndByte - entry.window.pcmStartByte);
    assert.equal(info.durationMs, entry.window.endMs - entry.window.startMs);
  }
  const rebuilt = assembleWindowBytes(entries);
  assert.equal(rebuilt.length, bytes.length);
  assert.equal(Buffer.compare(Buffer.from(rebuilt), Buffer.from(bytes)), 0);
});

test('a window that lost or gained a byte is refused before a record is built', () => {
  const { bytes, plan } = planFor(32000);
  const window = plan.windows[0];
  const slice = sliceWindowBytes(bytes, window, plan.info);
  const short = slice.subarray(0, slice.length - 2);
  assert.throws(() => assembleWindowBytes([{ window, bytes: short }]), (error) => {
    assert.equal(error.code, 'worker.window-mismatch');
    return true;
  });
  assert.throws(() => assembleWindowBytes([]), { code: 'worker.windows-missing' });
});

test('the job manifest names the note, its digest, and every window', () => {
  const { bytes, plan } = planFor(1440000);
  const manifest = buildJobManifest({
    plan,
    digest: 'a'.repeat(64),
    jobId: 'note-20261227T091500000Z-aaaaaaaaaaaa',
    recordedAt: '2026-12-27T09:15:00.000Z',
  });
  assert.equal(manifest.byteLength, 44 + 1440000);
  assert.equal(manifest.windowCount, 3);
  assert.equal(manifest.windows.length, 3);
  assert.equal(manifest.keepFileName, null);
  assert.equal(validateJobManifest(manifest), true);
  assert.equal(bytes.length, manifest.byteLength);
  assert.equal(windowFilePathName(2), 'window-2.wav');
});

test('a manifest with a missing digest, a broken window, or a bad time is refused', () => {
  const { plan } = planFor(32000);
  const good = buildJobManifest({
    plan,
    digest: 'b'.repeat(64),
    jobId: 'note-one',
    recordedAt: '2026-12-27T09:15:00.000Z',
    keepFileName: 'note-2026-12-27T09-15-00-000Z.wav',
  });
  assert.equal(validateJobManifest(good), true);
  const broken = [
    { ...good, jobId: 'bad id' },
    { ...good, digest: 'not-a-digest' },
    { ...good, recordedAt: 'sometime' },
    { ...good, keepFileName: 'note.exe' },
    { ...good, windows: [{ ...good.windows[0], byteLength: 12 }] },
    { ...good, windows: [{ ...good.windows[0], index: 3 }] },
    { ...good, windowCount: 2 },
  ];
  for (const manifest of broken) {
    assert.throws(() => validateJobManifest(manifest), (error) => {
      assert.ok(error instanceof AppError);
      assert.equal(error.code, 'worker.manifest-invalid');
      return true;
    });
  }
});
