// The window plan cuts one wave file into overlapping pieces that fit through
// the speech worker, and builds the whole file back from those pieces. Every
// piece carries a header of its own, so each piece reads as one wave file, and
// every offset stays on a frame boundary, so the pieces join without a gap and
// the rebuilt file holds the same bytes that the page recorded.

import { AppError } from '../shared/app-error.js';

export const wavHeaderBytes = 44;

const chunkAscii = (view, offset, length) => {
  let text = '';
  for (let index = 0; index < length; index += 1) text += String.fromCharCode(view.getUint8(offset + index));
  return text;
};

function writeAscii(view, offset, text) {
  for (let index = 0; index < text.length; index += 1) view.setUint8(offset + index, text.charCodeAt(index));
}

export function readWavInfo(source) {
  const bytes = source instanceof Uint8Array ? source : new Uint8Array(source);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 12) {
    throw new AppError('audio.wav-header-too-short', 'The audio bytes are too short to hold a WAV header.');
  }
  if (chunkAscii(view, 0, 4) !== 'RIFF' || chunkAscii(view, 8, 4) !== 'WAVE') {
    throw new AppError('audio.wav-signature-missing', 'The audio bytes do not start with a WAV signature.');
  }
  let format = null;
  let dataOffset = null;
  let dataSize = null;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const chunkId = chunkAscii(view, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (chunkId === 'fmt ' && body + 16 <= bytes.length) {
      format = {
        audioFormat: view.getUint16(body, true),
        channelCount: view.getUint16(body + 2, true),
        sampleRateHz: view.getUint32(body + 4, true),
        byteRate: view.getUint32(body + 8, true),
        blockAlign: view.getUint16(body + 12, true),
        bitsPerSample: view.getUint16(body + 14, true),
      };
    }
    if (chunkId === 'data') {
      dataOffset = body;
      dataSize = chunkSize;
    }
    offset = body + chunkSize + (chunkSize % 2);
  }
  if (!format) throw new AppError('audio.wav-format-missing', 'The WAV header has no format chunk.');
  if (dataOffset === null) throw new AppError('audio.wav-data-missing', 'The WAV header has no data chunk.');
  const available = Math.max(0, Math.min(dataSize, bytes.length - dataOffset));
  const durationMs = format.byteRate > 0 ? Math.round((available * 1000) / format.byteRate) : 0;
  return Object.freeze({ ...format, dataOffset, dataSize: available, durationMs });
}

export function buildWavBytes({ info, pcm }) {
  const bytes = new Uint8Array(wavHeaderBytes + pcm.length);
  const view = new DataView(bytes.buffer);
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + pcm.length, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, info.audioFormat, true);
  view.setUint16(22, info.channelCount, true);
  view.setUint32(24, info.sampleRateHz, true);
  view.setUint32(28, info.byteRate, true);
  view.setUint16(32, info.blockAlign, true);
  view.setUint16(34, info.bitsPerSample, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, pcm.length, true);
  bytes.set(pcm, wavHeaderBytes);
  return bytes;
}

function alignDown(value, blockAlign) {
  return Math.max(0, Math.floor(value / blockAlign) * blockAlign);
}

// The plan walks the sound once, holds one window per step, and keeps each
// window at or above the shortest note that the ingest step accepts, so the
// tail of a note joins the window before it rather than standing alone. The
// keep range of a window starts where the window before it stopped, so the
// shared sound at a seam belongs to one window alone when the note is rebuilt.
export function createWindowPlan(source, { sizeMs, overlapMs, minimumDurationMs }) {
  const bytes = source instanceof Uint8Array ? source : new Uint8Array(source);
  const info = readWavInfo(bytes);
  const { blockAlign } = info;
  const bytesPerMs = info.byteRate / 1000;
  const windowBytes = Math.max(blockAlign, alignDown(sizeMs * bytesPerMs, blockAlign));
  const minimumBytes = Math.max(blockAlign, alignDown(minimumDurationMs * bytesPerMs, blockAlign));
  const overlapBytes = Math.min(alignDown(overlapMs * bytesPerMs, blockAlign), Math.max(0, windowBytes - blockAlign));
  const total = info.dataSize;
  const windows = [];
  let startByte = 0;
  let endByte = Math.min(total, windowBytes);
  for (;;) {
    if (total - endByte < minimumBytes) endByte = total;
    const index = windows.length;
    windows.push(Object.freeze({
      index,
      startMs: Math.round((startByte * 1000) / info.byteRate),
      endMs: Math.round((endByte * 1000) / info.byteRate),
      pcmStartByte: startByte,
      pcmEndByte: endByte,
      keepFromPcmByte: index === 0 ? 0 : startByte + overlapBytes,
      keepToPcmByte: endByte,
      byteLength: wavHeaderBytes + (endByte - startByte),
    }));
    if (endByte >= total) break;
    startByte = endByte - overlapBytes;
    endByte = Math.min(total, startByte + windowBytes);
  }
  return Object.freeze({
    info,
    durationMs: info.durationMs,
    pcmSize: total,
    windowSizeMs: sizeMs,
    overlapMs,
    windows: Object.freeze(windows),
  });
}

export function sliceWindowBytes(source, window, info) {
  const bytes = source instanceof Uint8Array ? source : new Uint8Array(source);
  const pcm = bytes.subarray(info.dataOffset + window.pcmStartByte, info.dataOffset + window.pcmEndByte);
  return buildWavBytes({ info, pcm });
}

export function windowFilePathName(index) {
  return `window-${index}.wav`;
}

// The whole file comes back from the windows alone: the first window carries the
// header, and each window adds the sound that no window before it kept.
export function assembleWindowBytes(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new AppError('worker.windows-missing', 'No window of the note reached the worker.');
  }
  const ordered = [...entries].sort((left, right) => left.window.index - right.window.index);
  const pieces = [];
  let info = null;
  for (const entry of ordered) {
    const bytes = entry.bytes instanceof Uint8Array ? entry.bytes : new Uint8Array(entry.bytes);
    const read = readWavInfo(bytes);
    info ??= read;
    const expected = wavHeaderBytes + (entry.window.pcmEndByte - entry.window.pcmStartByte);
    if (bytes.length !== expected || bytes.length !== entry.window.byteLength) {
      throw new AppError('worker.window-mismatch', 'A window of the note does not hold the bytes that its manifest names.', {
        index: entry.window.index,
      });
    }
    const from = read.dataOffset + (entry.window.keepFromPcmByte - entry.window.pcmStartByte);
    const to = read.dataOffset + (entry.window.keepToPcmByte - entry.window.pcmStartByte);
    pieces.push(bytes.subarray(from, to));
  }
  const total = pieces.reduce((count, piece) => count + piece.length, 0);
  const pcm = new Uint8Array(total);
  let offset = 0;
  for (const piece of pieces) {
    pcm.set(piece, offset);
    offset += piece.length;
  }
  return buildWavBytes({ info, pcm });
}

export function buildJobManifest({ plan, digest, jobId, recordedAt, keepFileName = null }) {
  return {
    jobId,
    digest,
    recordedAt,
    keepFileName,
    byteLength: wavHeaderBytes + plan.pcmSize,
    durationMs: plan.durationMs,
    sampleRateHz: plan.info.sampleRateHz,
    channelCount: plan.info.channelCount,
    windowCount: plan.windows.length,
    windows: plan.windows.map((window) => ({ ...window })),
  };
}

const jobIdPattern = /^[A-Za-z0-9-]{1,80}$/;
const digestPattern = /^[a-f0-9]{64}$/;
const fileNamePattern = /^[A-Za-z0-9.-]{1,120}\.wav$/;

export function validateJobManifest(manifest) {
  if (manifest === null || typeof manifest !== 'object') {
    throw new AppError('worker.manifest-invalid', 'The manifest of the note is not readable.');
  }
  if (!jobIdPattern.test(String(manifest.jobId ?? ''))) {
    throw new AppError('worker.manifest-invalid', 'The manifest holds no job id that the worker can keep.');
  }
  if (!digestPattern.test(String(manifest.digest ?? ''))) {
    throw new AppError('worker.manifest-invalid', 'The manifest holds no digest of the whole note.');
  }
  if (!Array.isArray(manifest.windows) || manifest.windows.length === 0
    || manifest.windows.length !== manifest.windowCount) {
    throw new AppError('worker.manifest-invalid', 'The manifest holds no list of windows.');
  }
  manifest.windows.forEach((window, index) => {
    if (window.index !== index || !Number.isInteger(window.byteLength) || window.byteLength <= wavHeaderBytes
      || !Number.isInteger(window.pcmStartByte) || !Number.isInteger(window.pcmEndByte)
      || !Number.isInteger(window.keepFromPcmByte) || !Number.isInteger(window.keepToPcmByte)
      || window.keepFromPcmByte < window.pcmStartByte || window.keepToPcmByte > window.pcmEndByte
      || window.keepFromPcmByte > window.keepToPcmByte
      || window.byteLength !== wavHeaderBytes + (window.pcmEndByte - window.pcmStartByte)) {
      throw new AppError('worker.manifest-invalid', 'A window of the manifest is not readable.', { index });
    }
  });
  if (manifest.keepFileName !== null && manifest.keepFileName !== undefined
    && !fileNamePattern.test(String(manifest.keepFileName))) {
    throw new AppError('worker.manifest-invalid', 'The manifest names a kept file that the worker cannot read.');
  }
  const stamp = new Date(String(manifest.recordedAt ?? ''));
  if (Number.isNaN(stamp.getTime())) {
    throw new AppError('worker.manifest-invalid', 'The manifest holds no time for the note.');
  }
  return true;
}
