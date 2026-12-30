import { AppError } from '../shared/app-error.js';
import { normaliseWhitespace } from '../shared/text-utils.js';
import { defaultSettings } from '../settings/config.js';

export function assertEngineContract(engine) {
  if (engine === null || typeof engine !== 'object') {
    throw new AppError('transcription.engine-invalid', 'A transcription engine must be an object.');
  }
  if (typeof engine.name !== 'string' || engine.name.length === 0) {
    throw new AppError('transcription.engine-name-missing', 'A transcription engine needs a name.');
  }
  if (typeof engine.supportsFormat !== 'function') {
    throw new AppError('transcription.engine-format-check-missing', `The engine ${engine.name} has no supportsFormat function.`, { engine: engine.name });
  }
  if (typeof engine.transcribe !== 'function') {
    throw new AppError('transcription.engine-transcribe-missing', `The engine ${engine.name} has no transcribe function.`, { engine: engine.name });
  }
  return true;
}

export function createEngineRegistry() {
  const engines = new Map();
  const api = {
    register(engine) {
      assertEngineContract(engine);
      engines.set(engine.name, engine);
      return engine.name;
    },
    resolve(name) {
      const engine = engines.get(name);
      if (!engine) {
        throw new AppError('transcription.engine-unknown', `No transcription engine is registered under ${name}.`, { name });
      }
      return engine;
    },
    has(name) {
      return engines.has(name);
    },
    list() {
      return [...engines.keys()];
    },
  };
  return api;
}

// A capture path registers every engine that may answer and hands the registry
// the choices in order of preference. A choice carries a ready check when its
// engine depends on a file that may be missing, and the first engine whose
// check passes answers the note.
export function selectEngine(registry, choices) {
  for (const choice of choices) {
    if (!registry.has(choice.name)) continue;
    if (typeof choice.ready !== 'function' || choice.ready()) return registry.resolve(choice.name);
  }
  throw new AppError('transcription.no-engine-ready', 'No registered transcription engine is ready to answer.');
}

export function normaliseTranscript(result, settings = defaultSettings) {
  const thresholds = settings.transcription;
  const rawSegments = Array.isArray(result?.segments) ? result.segments : [];
  if (rawSegments.length === 0) {
    throw new AppError('transcription.empty-result', 'The transcription engine returned no segments.');
  }
  const kept = rawSegments
    .filter((segment) => (segment.confidence ?? 0) >= thresholds.segmentThreshold)
    .map((segment, index) => ({
      index,
      text: normaliseWhitespace(segment.text),
      startMs: segment.startMs ?? 0,
      endMs: segment.endMs ?? 0,
      confidence: segment.confidence ?? 0,
      words: (Array.isArray(segment.words) ? segment.words : []).map((word) => {
        const confidence = word.confidence ?? 0;
        return { text: normaliseWhitespace(word.text), confidence, lowConfidence: confidence < thresholds.wordThreshold };
      }),
    }));
  if (kept.length === 0) {
    throw new AppError('transcription.below-threshold', 'Every segment fell below the confidence threshold.');
  }
  const words = kept.flatMap((segment) => segment.words);
  const lowConfidence = words.filter((word) => word.lowConfidence).map((word) => word.text);
  const lowConfidenceRatio = words.length === 0 ? 0 : lowConfidence.length / words.length;
  const confidenceAverage = Math.round((kept.reduce((total, segment) => total + segment.confidence, 0) / kept.length) * 1000) / 1000;
  return {
    text: kept.map((segment) => segment.text).join(' ').trim(),
    segments: kept,
    lowConfidence,
    lowConfidenceRatio: Math.round(lowConfidenceRatio * 1000) / 1000,
    confidenceAverage,
    reviewSuggested: lowConfidenceRatio > thresholds.maxLowConfidenceRatio,
  };
}

export async function transcribeClip(clip, engine, settings = defaultSettings) {
  assertEngineContract(engine);
  if (!engine.supportsFormat(clip.format)) {
    throw new AppError('transcription.format-unsupported', `The engine ${engine.name} does not read the format ${clip.format}.`, { engine: engine.name, format: clip.format });
  }
  const result = await engine.transcribe(clip);
  const transcript = normaliseTranscript(result, settings);
  return Object.freeze({
    engineName: engine.name,
    clipId: clip.id,
    text: transcript.text,
    segments: transcript.segments,
    lowConfidence: transcript.lowConfidence,
    lowConfidenceRatio: transcript.lowConfidenceRatio,
    confidenceAverage: transcript.confidenceAverage,
    reviewSuggested: transcript.reviewSuggested,
  });
}
