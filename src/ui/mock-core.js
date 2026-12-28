import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ingestAudio } from '../audio/audio-ingest.js';
import { createScriptedEngine } from '../audio/scripted-engine.js';
import { runOffloadToExport } from '../pipeline/offload-pipeline.js';
import { defaultSettings, resolveDataPath } from '../settings/config.js';

// The preview page needs a capture step before the recording screen and the
// speech engine exist. This adapter stands where the engine will stand: it
// writes one short clip into the data root, hands it to the same ingest step
// and the same relay engine that the demo script uses, and returns the record
// that the chain exports. A real capture replaces this file, not the page.

export function buildSampleWavBuffer({ sampleRateHz = 16000, channelCount = 1, bitsPerSample = 16, dataSizeBytes = 32000 } = {}) {
  const header = Buffer.alloc(44);
  const blockAlign = channelCount * (bitsPerSample / 8);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataSizeBytes, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channelCount, 22);
  header.writeUInt32LE(sampleRateHz, 24);
  header.writeUInt32LE(sampleRateHz * blockAlign, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataSizeBytes, 40);
  return header;
}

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

export async function captureEntry({ settings = defaultSettings, now = new Date() } = {}) {
  const buffer = buildSampleWavBuffer();
  const filePath = resolveDataPath(settings, settings.recordings.folder, settings.ui.sampleFileName);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, buffer);
  const clip = ingestAudio({ filePath, byteLength: buffer.length, recordedAt: now, buffer }, settings);
  const engine = createScriptedEngine({ name: 'scripted-preview', formats: ['wav'], scripts: { [clip.filePath]: sampleSegments() } });
  return runOffloadToExport({ clip, engine, settings, now });
}
