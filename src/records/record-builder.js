import { AppError } from '../shared/app-error.js';
import { formatStamp, toIsoTime } from '../shared/time.js';
import { defaultSettings } from '../settings/config.js';
import { buildHabitPrompts } from './habit-prompts.js';

export function buildRecord({ clip, transcript, grammar, extractive, settings = defaultSettings, now = new Date() }) {
  const createdAt = toIsoTime(now);
  return {
    schemaVersion: 1,
    id: `record-${formatStamp(createdAt)}`,
    createdAt,
    audio: {
      filePath: clip.filePath,
      format: clip.format,
      durationMs: clip.durationMs,
      sampleRateHz: clip.sampleRateHz,
      channelCount: clip.channelCount,
    },
    transcript: {
      text: transcript.text,
      engineName: transcript.engineName,
      confidenceAverage: transcript.confidenceAverage,
      lowConfidenceRatio: transcript.lowConfidenceRatio,
      reviewSuggested: transcript.reviewSuggested === true,
      lowConfidence: [...(transcript.lowConfidence ?? [])],
      segments: transcript.segments.map((segment) => ({
        index: segment.index,
        text: segment.text,
        startMs: segment.startMs,
        endMs: segment.endMs,
        confidence: segment.confidence,
      })),
    },
    grammar: {
      findings: grammar.findings,
      summary: grammar.summary,
    },
    title: extractive.title,
    preface: extractive.preface,
    titleTokens: [...(extractive.titleTokens ?? [])],
    events: [
      { at: createdAt, type: 'record.created', details: { clipId: clip.id } },
      {
        at: createdAt,
        type: 'record.transcribed',
        details: { engineName: transcript.engineName, segmentCount: transcript.segments.length },
      },
    ],
    habitPrompts: buildHabitPrompts({ title: extractive.title, createdAt }, settings),
  };
}

export function addRecordEvent(record, { type, at = new Date(), details = {} }) {
  if (typeof type !== 'string' || type.length === 0) {
    throw new AppError('record.event-type-missing', 'A record event needs a type.');
  }
  return { ...record, events: [...record.events, { at: toIsoTime(at), type, details }] };
}

export function listRecordEvents(record) {
  return record.events.map((event) => `${event.at} ${event.type}`);
}
