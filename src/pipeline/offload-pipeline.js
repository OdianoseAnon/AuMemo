import { transcribeClip } from '../audio/transcription-adapter.js';
import { removeFillers } from '../text/filler-removal.js';
import { analyseGrammar } from '../text/grammar-heuristics.js';
import { generateExtractive } from '../text/extractive-titling.js';
import { buildRecord } from '../records/record-builder.js';
import { writeRecordExport } from '../records/export-writer.js';
import { defaultSettings } from '../settings/config.js';

export async function runOffloadPipeline({ clip, engine, settings = defaultSettings, now = new Date() }) {
  const stages = [];
  const transcript = await transcribeClip(clip, engine, settings);
  stages.push({ stage: 'transcribe', engineName: transcript.engineName, segmentCount: transcript.segments.length });

  const fillerResult = removeFillers(transcript.text, settings);
  stages.push({ stage: 'remove-fillers', removedCount: fillerResult.removedCount });

  const grammar = analyseGrammar(fillerResult.text, settings);
  stages.push({ stage: 'analyse-grammar', findingCount: grammar.summary.total });

  const extractive = generateExtractive(fillerResult.text, settings);
  stages.push({ stage: 'extract-summary', title: extractive.title });

  const record = buildRecord({
    clip,
    transcript: { ...transcript, text: fillerResult.text },
    grammar,
    extractive,
    settings,
    now,
  });
  stages.push({ stage: 'build-record', recordId: record.id });

  return Object.freeze({ record, fillerResult, stages });
}

export async function runOffloadToExport(options) {
  const pipelineResult = await runOffloadPipeline(options);
  const exported = await writeRecordExport(pipelineResult.record, {
    settings: options.settings ?? defaultSettings,
    writer: options.writer,
  });
  return { ...pipelineResult, exported };
}
