import path from 'node:path';
import { AppError } from '../shared/app-error.js';
import { formatStamp, toIsoTime } from '../shared/time.js';
import { defaultSettings, getFormatSpec } from '../settings/config.js';

export function detectAudioFormat(filePath, settings = defaultSettings) {
  const extension = path.extname(String(filePath ?? '')).toLowerCase();
  const format = settings.audio.allowedFormats
    .find((candidate) => settings.audio.formats[candidate].extension === extension);
  if (!format) {
    throw new AppError('audio.unsupported-format', `The extension ${extension} is not an allowed audio format.`, { filePath, extension });
  }
  return format;
}

export function parseWavHeader(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    throw new AppError('audio.wav-header-too-short', 'The audio buffer is too short to hold a WAV header.');
  }
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    throw new AppError('audio.wav-signature-missing', 'The audio buffer does not start with a WAV signature.');
  }
  let formatChunk = null;
  let dataSize = null;
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (chunkId === 'fmt ' && body + 16 <= buffer.length) {
      formatChunk = {
        audioFormat: buffer.readUInt16LE(body),
        channelCount: buffer.readUInt16LE(body + 2),
        sampleRateHz: buffer.readUInt32LE(body + 4),
        byteRate: buffer.readUInt32LE(body + 8),
        blockAlign: buffer.readUInt16LE(body + 12),
        bitsPerSample: buffer.readUInt16LE(body + 14),
      };
    }
    if (chunkId === 'data') dataSize = chunkSize;
    offset = body + chunkSize + (chunkSize % 2);
  }
  if (!formatChunk) {
    throw new AppError('audio.wav-format-missing', 'The WAV header has no format chunk.');
  }
  if (dataSize === null) {
    throw new AppError('audio.wav-data-missing', 'The WAV header has no data chunk.');
  }
  const durationMs = formatChunk.byteRate > 0 ? Math.round((dataSize * 1000) / formatChunk.byteRate) : 0;
  return Object.freeze({
    audioFormat: formatChunk.audioFormat,
    sampleRateHz: formatChunk.sampleRateHz,
    channelCount: formatChunk.channelCount,
    bitsPerSample: formatChunk.bitsPerSample,
    byteRate: formatChunk.byteRate,
    durationMs,
  });
}

export function buildClipId(filePath, recordedAt) {
  const base = path.basename(String(filePath), path.extname(String(filePath)));
  const slug = base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `${slug || 'clip'}-${formatStamp(recordedAt)}`;
}

export function ingestAudio(input, settings = defaultSettings) {
  const { filePath, byteLength, recordedAt = new Date(), buffer } = input ?? {};
  if (!filePath) {
    throw new AppError('audio.path-missing', 'An audio file path is required.');
  }
  const format = detectAudioFormat(filePath, settings);
  if (!Number.isInteger(byteLength) || byteLength <= 0) {
    throw new AppError('audio.size-invalid', 'The audio size must be a positive whole number of bytes.', { byteLength });
  }
  if (byteLength > settings.audio.maxFileSizeBytes) {
    throw new AppError('audio.size-too-large', 'The audio file is larger than the configured limit.', { byteLength });
  }
  const spec = getFormatSpec(settings, format);
  let header = null;
  if (spec.parser === 'wav-header') {
    header = parseWavHeader(buffer);
    if (header.durationMs < settings.audio.minimumDurationMs) {
      throw new AppError('audio.duration-too-short', 'The audio clip is shorter than the configured minimum.', { durationMs: header.durationMs });
    }
  }
  return Object.freeze({
    id: buildClipId(filePath, recordedAt),
    filePath,
    format,
    mimeType: spec.mimeType,
    byteLength,
    recordedAt: toIsoTime(recordedAt),
    sampleRateHz: header?.sampleRateHz ?? null,
    channelCount: header?.channelCount ?? null,
    durationMs: header?.durationMs ?? null,
  });
}
