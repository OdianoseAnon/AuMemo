import path from 'node:path';
import { AppError } from '../shared/app-error.js';

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}

function cloneValue(value) {
  if (Array.isArray(value)) return value.map(cloneValue);
  if (isPlainObject(value)) {
    const copy = {};
    for (const [key, entry] of Object.entries(value)) copy[key] = cloneValue(entry);
    return copy;
  }
  return value;
}

export const audioFormats = Object.freeze({
  wav: { format: 'wav', extension: '.wav', mimeType: 'audio/wav', parser: 'wav-header' },
  mp3: { format: 'mp3', extension: '.mp3', mimeType: 'audio/mpeg', parser: 'opaque' },
  m4a: { format: 'm4a', extension: '.m4a', mimeType: 'audio/mp4', parser: 'opaque' },
  ogg: { format: 'ogg', extension: '.ogg', mimeType: 'audio/ogg', parser: 'opaque' },
  flac: { format: 'flac', extension: '.flac', mimeType: 'audio/flac', parser: 'opaque' },
});

export const defaultSettings = deepFreeze({
  dataRoot: 'var',
  modelRoot: 'models',
  audio: {
    formats: audioFormats,
    allowedFormats: ['wav', 'mp3', 'm4a', 'ogg', 'flac'],
    maxFileSizeBytes: 52428800,
    minimumDurationMs: 200,
  },
  transcription: {
    segmentThreshold: 0.4,
    wordThreshold: 0.55,
    maxLowConfidenceRatio: 0.25,
    local: {
      name: 'local-speech',
      runtime: 'whisper-cli',
      runtimeArguments: [],
      versionArguments: ['--version'],
      modelFileName: 'ggml-base.en.bin',
      outputFolder: 'transcripts',
      formats: ['wav'],
      timeoutMs: 120000,
    },
    fallback: {
      name: 'scripted-preview',
      formats: ['wav'],
    },
  },
  fillers: {
    words: ['um', 'uh', 'er', 'ah', 'erm', 'mm', 'hmm'],
    phrases: ['you know', 'i mean', 'sort of', 'kind of', 'basically', 'so yeah', 'or something'],
  },
  grammar: {
    maxSentenceWords: 35,
  },
  titling: {
    titleWordCount: 4,
    prefaceSentenceCount: 2,
    minimumTokenLength: 4,
    positionDecay: 0.85,
    stopWords: [
      'about', 'after', 'again', 'also', 'and', 'because', 'been', 'before', 'but',
      'could', 'does', 'from', 'going', 'have', 'into', 'just', 'really', 'should',
      'that', 'their', 'them', 'then', 'there', 'these', 'they', 'this', 'those',
      'through', 'very', 'want', 'what', 'when', 'where', 'which', 'while', 'with',
      'would', 'your',
    ],
  },
  recordings: {
    folder: 'recordings',
    filePrefix: 'note',
    maxNameAttempts: 100,
  },
  vault: {
    databaseName: 'aumemo-vault',
    storeName: 'clips',
    fallbackPrefix: 'aumemo-vault-clip',
  },
  windows: {
    sizeMs: 20000,
    overlapMs: 2000,
    tokensPerSecond: 2.5,
    seamEditRatio: 0.35,
  },
  redaction: {
    placeholder: 'removed',
    patterns: [
      {
        id: 'email',
        expression: '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}',
        placeholder: 'removed email address',
      },
      {
        id: 'phone',
        expression: '(?:\\+?\\d{1,3}[ -]?)?(?:\\d[ -]?){9,}\\d',
        placeholder: 'removed phone number',
      },
      {
        id: 'long-number',
        expression: '\\b\\d{9,}\\b',
        placeholder: 'removed long number',
      },
    ],
  },
  worker: {
    host: '127.0.0.1',
    port: 4175,
    healthPath: '/health',
    clientPath: '/api/worker/jobs',
    jobsFolder: 'worker-jobs',
    receiptFolder: 'worker-receipts',
    healthTimeoutMs: 10000,
    pollIntervalMs: 100,
    windowTimeoutMs: 120000,
    jobTimeoutMs: 300000,
  },
  upload: {
    maxAttempts: 3,
    backoffMs: 300,
    requestTimeoutMs: 30000,
  },
  export: {
    recordsFolder: 'records',
    foodLogFolder: 'food-logs',
    markdownExtension: '.md',
    jsonExtension: '.json',
    recordFilePrefix: 'record',
    foodLogFilePrefix: 'food-log',
  },
  habit: {
    promptTemplates: [
      { id: 'follow-up', cadence: 'daily', template: 'Did you follow up on {title}?' },
      { id: 'review', cadence: 'weekly', template: 'Read the notes about {title} once more.' },
    ],
  },
  nutrition: {
    cacheTtlMs: 300000,
  },
  ui: {
    host: '127.0.0.1',
    port: 4173,
    readingWidthChars: 68,
    elapsedTickMs: 100,
    eventTags: ['Sleep', 'Work', 'Meal', 'Reset'],
    artifactFolder: 'ui-artifacts',
    timelineFolder: 'timeline',
    timelineFileName: 'check-ins.json',
    iconSource: 'assets/aumemo-icon.svg',
    iconFileName: 'favicon.svg',
    iconPixelSize: 32,
    checkDataFolder: 'data',
    checkReportFolder: 'html-report',
    checkRunFolder: 'runs',
    checkServerReadyTimeoutMs: 30000,
  },
  flags: {
    calorieEpic: false,
  },
});

export function mergeSettings(base, overrides) {
  if (overrides === undefined || overrides === null) return base;
  if (!isPlainObject(overrides)) {
    throw new AppError('settings.override-invalid', 'A settings override must be a plain object.', { received: typeof overrides });
  }
  const merged = { ...base };
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) continue;
    const current = base[key];
    if (isPlainObject(value) && isPlainObject(current)) merged[key] = mergeSettings(current, value);
    else merged[key] = cloneValue(value);
  }
  return merged;
}

export function loadSettings(overrides = {}) {
  return deepFreeze(mergeSettings(defaultSettings, overrides));
}

export function getFormatSpec(settings, format) {
  const spec = settings.audio.formats[format];
  if (!spec) {
    throw new AppError('audio.unsupported-format', `The audio format ${format} is not configured.`, { format });
  }
  return spec;
}

export function listSupportedFormats(settings) {
  return [...settings.audio.allowedFormats];
}

export function resolveDataPath(settings, ...segments) {
  return path.resolve(settings.dataRoot, ...segments);
}

// Model weights sit in the ignored models folder beside the data root, so a
// fresh clone holds no weight and the local speech engine stays off until a
// person puts the model file there.
export function resolveModelPath(settings, ...segments) {
  return path.resolve(settings.modelRoot, ...segments);
}

export function resolveExportFolder(settings, kind) {
  const folders = {
    records: settings.export.recordsFolder,
    'food-logs': settings.export.foodLogFolder,
  };
  const folder = folders[kind];
  if (!folder) {
    throw new AppError('settings.unknown-export-kind', `The export kind ${kind} is not configured.`, { kind });
  }
  return resolveDataPath(settings, folder);
}
