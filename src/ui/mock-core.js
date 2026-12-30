import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ingestAudio } from '../audio/audio-ingest.js';
import { createLocalSpeechEngine, hasModelWeights } from '../audio/local-speech-engine.js';
import { createScriptedEngine } from '../audio/scripted-engine.js';
import { createEngineRegistry, selectEngine } from '../audio/transcription-adapter.js';
import { runOffloadToExport } from '../pipeline/offload-pipeline.js';
import { defaultSettings, resolveDataPath } from '../settings/config.js';
import { AppError } from '../shared/app-error.js';
import { formatStamp } from '../shared/time.js';

// The preview page records a note in the browser and posts the recorded bytes
// here. This step writes the recording into the recordings folder of the data
// root, hands the clip to the same ingest step and the same pipeline that the
// demo script uses, and returns the record that the chain exports. The engine
// that reads the words comes from the registry: the local speech engine
// answers while its model file sits in the ignored models folder, and the
// scripted engine answers otherwise, so offline runs and tests stay the same.

export function sampleSegments() {
  return [
    {
      text: 'Um, I need to call the bank about the mortgage tomorrow.',
      startMs: 0,
      endMs: 3200,
      confidence: 0.93,
      words: [{ text: 'need', confidence: 0.93 }, { text: 'mortgage', confidence: 0.9 }],
    },
    {
      text: 'You know, the rate letter arrived and the deadline is Friday.',
      startMs: 3200,
      endMs: 5200,
      confidence: 0.88,
      words: [{ text: 'deadline', confidence: 0.45 }],
    },
  ];
}

// A capture that lands in the same millisecond as its neighbour moves one
// millisecond on for each attempt, so two notes never share a file name, a
// clip id, or a record id.
function recordingTime(now, attempt) {
  return new Date(now.getTime() + attempt - 1);
}

// Each recording takes a name of its own, so a record always points at the
// clip that made it. The first attempt keeps the stamp of the capture.
export function nameRecording({ now = new Date(), settings = defaultSettings, attempt = 1 } = {}) {
  const extension = settings.audio.formats.wav.extension;
  return `${settings.recordings.filePrefix}-${formatStamp(recordingTime(now, attempt))}${extension}`;
}

// The recording takes the first free name in the folder. The write refuses to
// replace a file that is already there, so a capture that lands on a taken
// name moves on to the next millisecond and both clips keep their bytes.
async function writeRecording({ bytes, settings, now }) {
  const folder = resolveDataPath(settings, settings.recordings.folder);
  try {
    await mkdir(folder, { recursive: true });
  } catch {
    throw new AppError('capture.write-failed', 'The recording could not be written to the data folder.');
  }
  for (let attempt = 1; attempt <= settings.recordings.maxNameAttempts; attempt += 1) {
    const recordedAt = recordingTime(now, attempt);
    const fileName = nameRecording({ now, settings, attempt });
    const filePath = path.join(folder, fileName);
    try {
      await writeFile(filePath, bytes, { flag: 'wx' });
      return { fileName, filePath, recordedAt };
    } catch (error) {
      if (error?.code !== 'EEXIST') {
        throw new AppError('capture.write-failed', 'The recording could not be written to the data folder.');
      }
    }
  }
  throw new AppError('capture.name-taken', 'Every recording name in the same millisecond was taken.');
}

// The registry holds the local speech engine and the scripted engine. The
// local engine answers while its model file is in place, and the scripted
// engine answers otherwise, so the preview and the tests need no weights.
function captureEngine({ settings, clip, segments, runner }) {
  const registry = createEngineRegistry();
  registry.register(createLocalSpeechEngine({ settings, runner }));
  registry.register(createScriptedEngine({
    name: settings.transcription.fallback.name,
    formats: settings.transcription.fallback.formats,
    scripts: { [clip.filePath]: segments },
  }));
  return selectEngine(registry, [
    { name: settings.transcription.local.name, ready: () => hasModelWeights(settings) },
    { name: settings.transcription.fallback.name },
  ]);
}

// A step that stops after the recording reached the disk names the kept file
// on the failure, so the preview server can say where the sound of the note
// stays.
function keepRecording(error, fileName) {
  if (!(error instanceof AppError)) return error;
  return new AppError(error.code, error.message, { ...error.details, keptFileName: fileName });
}

// The worker pipeline keeps its copy of the sound through the same name guard,
// so a clip that lands on a taken name moves on to the next millisecond too.
export async function writeRecordingCopy({ bytes, settings = defaultSettings, now = new Date() } = {}) {
  const written = await writeRecording({ bytes, settings, now });
  return Object.freeze({ fileName: written.fileName, filePath: written.filePath });
}

// The recording is written to disk before any step reads it, so a step that
// stops keeps the sound of the note in the recordings folder.
export async function captureEntry({ bytes, settings = defaultSettings, now = new Date(), segments = sampleSegments(), runner } = {}) {
  const written = await writeRecording({ bytes, settings, now });
  try {
    const clip = ingestAudio({ filePath: written.filePath, byteLength: bytes.length, recordedAt: written.recordedAt, buffer: bytes }, settings);
    const engine = captureEngine({ settings, clip, segments, runner });
    return await runOffloadToExport({ clip, engine, settings, now: written.recordedAt });
  } catch (error) {
    throw keepRecording(error, written.fileName);
  }
}
