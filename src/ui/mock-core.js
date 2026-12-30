import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ingestAudio } from '../audio/audio-ingest.js';
import { createScriptedEngine } from '../audio/scripted-engine.js';
import { runOffloadToExport } from '../pipeline/offload-pipeline.js';
import { defaultSettings, resolveDataPath } from '../settings/config.js';
import { AppError } from '../shared/app-error.js';
import { formatStamp } from '../shared/time.js';

// The preview page records a note in the browser and posts the recorded bytes
// here. This adapter stands where the speech engine will stand: it writes the
// recording into the recordings folder of the data root, hands the clip to the
// same ingest step and the same relay engine that the demo script uses, and
// returns the record that the chain exports. A real speech engine replaces the
// engine that this file builds, and the page stays as it stands.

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

// Each recording takes a name of its own, so two notes never share one file and
// a record always points at the clip that made it.
export function nameRecording({ now = new Date(), settings = defaultSettings } = {}) {
  const extension = settings.audio.formats.wav.extension;
  return `${settings.recordings.filePrefix}-${formatStamp(now)}${extension}`;
}

// The recording is written to disk before any step reads it, so a step that
// stops keeps the sound of the note in the recordings folder.
export async function writeRecordingCopy({ bytes, settings = defaultSettings, now = new Date() } = {}) {
  const fileName = nameRecording({ now, settings });
  const filePath = resolveDataPath(settings, settings.recordings.folder, fileName);
  try {
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, bytes);
  } catch {
    throw new AppError('capture.write-failed', 'The recording could not be written to the data folder.');
  }
  return Object.freeze({ fileName, filePath });
}

export async function captureEntry({ bytes, settings = defaultSettings, now = new Date(), segments = sampleSegments() } = {}) {
  const { filePath } = await writeRecordingCopy({ bytes, settings, now });
  const clip = ingestAudio({ filePath, byteLength: bytes.length, recordedAt: now, buffer: bytes }, settings);
  const engine = createScriptedEngine({ name: 'scripted-preview', formats: ['wav'], scripts: { [clip.filePath]: segments } });
  return runOffloadToExport({ clip, engine, settings, now });
}
