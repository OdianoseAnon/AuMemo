import { existsSync } from 'node:fs';
import { writeRecordingCopy, sampleSegments } from '../ui/mock-core.js';
import { ingestAudio } from '../audio/audio-ingest.js';
import { assembleWindowBytes, windowFilePathName } from '../audio/window-plan.js';
import { createLocalSpeechEngine, hasModelWeights } from '../audio/local-speech-engine.js';
import { createScriptedEngine } from '../audio/scripted-engine.js';
import { createEngineRegistry, selectEngine, transcribeClip } from '../audio/transcription-adapter.js';
import { mergeWindowTranscripts } from '../audio/seam-dedupe.js';
import { runOffloadToExport } from '../pipeline/offload-pipeline.js';
import { defaultSettings, resolveDataPath } from '../settings/config.js';
import { AppError } from '../shared/app-error.js';
import { sha256HexSync } from '../shared/content-digest.js';

// The worker reads one job the way the page planned it: the windows come back
// together into the whole note, the digest of the whole note has to match the
// digest of the manifest, the recordings folder keeps one copy of the sound, and
// every window is transcribed on its own before the seams join. The worker picks
// its engine the way the capture route does: the local speech engine answers
// every window while its model file sits in the ignored models folder, and the
// scripted worker engine speaks the sample words for the first window and stays
// silent for the windows after it, so a fresh clone and a browser check finish
// a note with no weights.

const workerScriptedName = 'scripted-worker';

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

// The registry holds the two engines that a worker note may use. The scripted
// engine takes the script of one window, so each window registers its own
// script before the choice is made, and the local engine answers while the
// model file sits in the configured models folder. The choice is made once for
// the whole note, so every window of one note reads through one engine.
function windowEngine({ settings, registry, clipPath, script, localReady }) {
  registry.register(createScriptedEngine({
    name: workerScriptedName,
    formats: settings.transcription.fallback.formats,
    scripts: { [clipPath]: script },
  }));
  return selectEngine(registry, [
    { name: settings.transcription.local.name, ready: () => localReady },
    { name: workerScriptedName },
  ]);
}

// Every window is transcribed on its own. The local engine reads the window
// file from the job folder, so the scratch sound stays in the folder that the
// worker purges, and the word list of one window takes the job id, so two notes
// that finish together never share one scratch file. A window whose script is
// empty stays silent under the scripted engine, while the local engine reads
// every window of the note.
async function transcribeWindows({ manifest, ordered, settings, recordedAt, segmentsForWindow }) {
  const registry = createEngineRegistry();
  registry.register(createLocalSpeechEngine({ settings }));
  const localReady = hasModelWeights(settings);
  const transcripts = [];
  for (const entry of ordered) {
    const index = entry.window.index;
    const clipPath = resolveDataPath(settings, settings.worker.jobsFolder, manifest.jobId, windowFilePathName(index));
    const script = segmentsForWindow(index);
    const engine = windowEngine({ settings, registry, clipPath, script, localReady });
    const usesLocal = engine.name === settings.transcription.local.name;
    if (!usesLocal && (!Array.isArray(script) || script.length === 0)) {
      transcripts.push({
        index,
        startMs: entry.window.startMs,
        endMs: entry.window.endMs,
        transcript: silentTranscript(engine.name),
      });
      continue;
    }
    const windowClip = Object.freeze({
      id: `${manifest.jobId}-window-${index}`,
      filePath: clipPath,
      format: 'wav',
      recordedAt: recordedAt.toISOString(),
    });
    transcripts.push({
      index,
      startMs: entry.window.startMs,
      endMs: entry.window.endMs,
      transcript: await transcribeClip(windowClip, engine, settings),
    });
  }
  return transcripts;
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
    const transcripts = await transcribeWindows({ manifest, ordered, settings, recordedAt, segmentsForWindow });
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
