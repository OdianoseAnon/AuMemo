import { existsSync } from 'node:fs';
import { writeRecordingCopy, sampleSegments } from '../ui/mock-core.js';
import { ingestAudio } from '../audio/audio-ingest.js';
import { assembleWindowBytes } from '../audio/window-plan.js';
import { createScriptedEngine } from '../audio/scripted-engine.js';
import { transcribeClip } from '../audio/transcription-adapter.js';
import { mergeWindowTranscripts } from '../audio/seam-dedupe.js';
import { runOffloadToExport } from '../pipeline/offload-pipeline.js';
import { defaultSettings, resolveDataPath } from '../settings/config.js';
import { AppError } from '../shared/app-error.js';
import { sha256HexSync } from '../shared/content-digest.js';

// The worker reads one job the way the page planned it: the windows come back
// together into the whole note, the digest of the whole note has to match the
// digest of the manifest, the recordings folder keeps one copy of the sound, and
// every window is transcribed on its own before the seams join. The preview
// engine speaks the sample words for the first window and stays silent for the
// windows after it, and a real speech engine replaces that one step alone.

export function previewWindowSegments(index) {
  return index === 0 ? sampleSegments() : [];
}

function silentTranscript(engineName) {
  return Object.freeze({
    engineName,
    clipId: 'window-silent',
    text: '',
    segments: [],
    lowConfidence: [],
    lowConfidenceRatio: 0,
    confidenceAverage: 0,
    reviewSuggested: false,
  });
}

function withKeptFileName(error, keptFileName) {
  if (error instanceof AppError) {
    return new AppError(error.code, error.message, { ...error.details, keptFileName });
  }
  return new AppError('worker.failed', 'The speech worker could not finish the note.', { keptFileName });
}

export async function runWindowPipeline({
  manifest,
  windowEntries,
  settings = defaultSettings,
  segmentsForWindow = previewWindowSegments,
}) {
  const recordedAt = new Date(manifest.recordedAt);
  const wholeBytes = assembleWindowBytes(windowEntries);
  const digest = sha256HexSync(wholeBytes);
  if (digest !== manifest.digest) {
    throw new AppError('worker.manifest-mismatch', 'The windows of the note do not add up to the digest of the manifest.');
  }
  const wholeBuffer = Buffer.from(wholeBytes);
  const ordered = [...windowEntries].sort((left, right) => left.window.index - right.window.index);

  let recording = null;
  let keptFileName = null;
  if (manifest.keepFileName) {
    const filePath = resolveDataPath(settings, settings.recordings.folder, manifest.keepFileName);
    if (existsSync(filePath)) recording = { fileName: manifest.keepFileName, filePath };
  }
  if (!recording) {
    recording = await writeRecordingCopy({ bytes: wholeBuffer, settings, now: recordedAt });
    keptFileName = recording.fileName;
  }

  try {
    const clip = ingestAudio({
      filePath: recording.filePath,
      byteLength: wholeBytes.length,
      recordedAt,
      buffer: wholeBuffer,
    }, settings);
    const transcripts = [];
    let engineName = 'scripted-worker';
    for (const entry of ordered) {
      const script = segmentsForWindow(entry.window.index);
      if (!Array.isArray(script) || script.length === 0) {
        transcripts.push({
          index: entry.window.index,
          startMs: entry.window.startMs,
          endMs: entry.window.endMs,
          transcript: silentTranscript(engineName),
        });
        continue;
      }
      const windowFile = `window-${entry.window.index}.wav`;
      const windowClip = Object.freeze({
        id: `window-${entry.window.index}`,
        filePath: windowFile,
        format: 'wav',
        recordedAt: recordedAt.toISOString(),
      });
      const engine = createScriptedEngine({
        name: 'scripted-worker',
        formats: ['wav'],
        scripts: { [windowFile]: script },
      });
      engineName = engine.name;
      transcripts.push({
        index: entry.window.index,
        startMs: entry.window.startMs,
        endMs: entry.window.endMs,
        transcript: await transcribeClip(windowClip, engine, settings),
      });
    }
    const merged = mergeWindowTranscripts({ windows: transcripts, settings });
    const wholeClip = Object.freeze({
      ...clip,
      digest,
      windowCount: manifest.windowCount,
      windowSizeMs: settings.windows.sizeMs,
      overlapMs: settings.windows.overlapMs,
    });
    const result = await runOffloadToExport({ clip: wholeClip, transcript: merged, settings, now: recordedAt });
    return Object.freeze({ ...result, digest, keptFileName: recording.fileName });
  } catch (error) {
    if (keptFileName) throw withKeptFileName(error, keptFileName);
    throw error;
  }
}
