import { readFile, stat } from 'node:fs/promises';
import { ingestAudio } from '../src/audio/audio-ingest.js';
import { createScriptedEngine } from '../src/audio/scripted-engine.js';
import { runOffloadToExport } from '../src/pipeline/offload-pipeline.js';
import { loadSettings } from '../src/settings/config.js';

const audioPath = process.argv[2] ?? 'recordings/sample-note.wav';
const dataRoot = process.argv[3];
const settings = loadSettings(dataRoot ? { dataRoot } : {});

const demoScript = [
  {
    text: 'Um, I need to call the bank about the mortgage tomorrow. Basically the rate letter arrived and the deadline is Friday.',
    startMs: 0,
    endMs: 5200,
    confidence: 0.92,
    words: [
      { text: 'I', confidence: 0.95 },
      { text: 'need', confidence: 0.93 },
      { text: 'to', confidence: 0.91 },
      { text: 'call', confidence: 0.9 },
      { text: 'the', confidence: 0.92 },
      { text: 'bank', confidence: 0.7 },
    ],
  },
];

const buffer = await readFile(audioPath);
const info = await stat(audioPath);
const clip = ingestAudio({ filePath: audioPath, byteLength: info.size, recordedAt: info.mtime, buffer }, settings);
const engine = createScriptedEngine({ name: 'scripted-demo', formats: ['wav'], scripts: { [clip.filePath]: demoScript } });
const result = await runOffloadToExport({ clip, engine, settings });

process.stdout.write(`${JSON.stringify({
  recordId: result.record.id,
  title: result.record.title,
  wordCount: result.record.transcript.text.split(' ').length,
  findingCodes: result.record.grammar.findings.map((finding) => finding.code),
  markdownPath: result.exported.markdownPath,
  jsonPath: result.exported.jsonPath,
}, null, 2)}\n`);
