import { transcribeClip } from '../audio/transcription-adapter.js';
import { removeFillers } from '../text/filler-removal.js';
import { redactSegments, redactText } from '../text/redaction.js';
import { analyseGrammar } from '../text/grammar-heuristics.js';
import { generateExtractive } from '../text/extractive-titling.js';
import { buildRecord } from '../records/record-builder.js';
import { writeRecordExport } from '../records/export-writer.js';
import { defaultSettings } from '../settings/config.js';

// The chain takes one clip, or one transcript that the speech worker built from
// the windows of a clip, and walks it through the same steps: fillers leave the
// words, the configured patterns are redacted, the grammar notes and the topic
// line read the clean text, and the record is built from all of it.
export async function runOffloadPipeline({
  clip,
  engine = null,
  transcript: prepared = null,
  settings = defaultSettings,
  now = new Date(),
}) {
  const stages = [];
  const transcript = prepared ?? await transcribeClip(clip, engine, settings);
  stages.push({
    stage: 'transcribe',
    engineName: transcript.engineName ?? engine?.name ?? 'unknown',
    segmentCount: (transcript.segments ?? []).length,
  });

  const fillerResult = removeFillers(transcript.text, settings);
  stages.push({ stage: 'remove-fillers', removedCount: fillerResult.removedCount });

  const redaction = redactText(fillerResult.text, settings);
  stages.push({ stage: 'redact-text', appliedCount: redaction.appliedCount });

  const grammar = analyseGrammar(redaction.text, settings);
  stages.push({ stage: 'analyse-grammar', findingCount: grammar.summary.total });

  const extractive = generateExtractive(redaction.text, settings);
  stages.push({ stage: 'extract-summary', title: extractive.title });

  const redactedSegments = redactSegments(transcript.segments ?? [], settings);
  const record = buildRecord({
    clip,
    transcript: {
      ...transcript,
      text: redaction.text,
      segments: redactedSegments.segments,
      redaction: redaction.summary,
      seam: transcript.seam ?? null,
    },
    grammar,
    extractive,
    settings,
    now,
    diagnostics: {
      engineName: transcript.engineName ?? engine?.name ?? 'unknown',
      segmentCount: (transcript.segments ?? []).length,
      fillerRemovedCount: fillerResult.removedCount,
      redactionAppliedCount: redaction.appliedCount,
      redactionPatternIds: [...new Set([...redaction.patternIds, ...redactedSegments.patternIds])],
      seamTrimmedCount: transcript.seam?.trimmedCount ?? 0,
      seamKeepBothCount: transcript.seam?.keepBothCount ?? 0,
    },
  });
  stages.push({ stage: 'build-record', recordId: record.id });

  return Object.freeze({ record, fillerResult, stages, redaction: redaction.summary });
}

export async function runOffloadToExport(options) {
  const pipelineResult = await runOffloadPipeline(options);
  const exported = await writeRecordExport(pipelineResult.record, {
    settings: options.settings ?? defaultSettings,
    writer: options.writer,
  });
  return { ...pipelineResult, exported };
}

