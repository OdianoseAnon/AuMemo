import { normaliseWhitespace, splitIntoSentences, tokeniseWords } from '../shared/text-utils.js';
import { buildEngineStatus } from './capture-view.js';

// The view models in this folder turn one stored record into the shape that the
// page draws. They read plain data and return plain data, so the page never
// holds a rule of its own and a test reads the same value the page reads.

export function countWords(text) {
  return tokeniseWords(text).length;
}

export function formatOffset(milliseconds) {
  const total = Number.isFinite(milliseconds) ? Math.max(0, Math.round(milliseconds / 1000)) : 0;
  const minutes = String(Math.floor(total / 60)).padStart(2, '0');
  const seconds = String(total % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

export function describeTranscriptLines(text, findings) {
  const warnings = findings.filter((finding) => finding.severity === 'warning');
  return splitIntoSentences(text).map((sentence) => ({
    text: sentence.text,
    flagged: warnings.some((finding) => finding.position >= sentence.startIndex && finding.position < sentence.endIndex),
  }));
}

export function buildDownloads(recordId) {
  const key = encodeURIComponent(recordId);
  return [
    { kind: 'markdown', label: 'Download Markdown', href: `/api/download/${key}/markdown` },
    { kind: 'json', label: 'Download JSON', href: `/api/download/${key}/json` },
  ];
}

export function buildAudioFacts(audio) {
  const channelCount = audio.channelCount === null || audio.channelCount === undefined
    ? 'unknown'
    : `${audio.channelCount} ${audio.channelCount === 1 ? 'channel' : 'channels'}`;
  const sampleRate = audio.sampleRateHz ? `${audio.sampleRateHz} samples per second` : 'unknown';
  const duration = audio.durationMs === null || audio.durationMs === undefined ? 'unknown' : formatOffset(audio.durationMs);
  return [
    { label: 'Format', value: audio.format ?? 'unknown' },
    { label: 'Duration', value: duration },
    { label: 'Sample rate', value: sampleRate },
    { label: 'Channels', value: channelCount },
  ];
}

function buildFindingNotes(findings) {
  return findings.map((finding) => ({
    code: finding.code,
    message: finding.message,
    severity: finding.severity,
    severityLabel: finding.severity === 'warning' ? 'Check' : 'Note',
  }));
}

// The diagnostics of a record travel with its entry in a compact shape, so a
// reader sees which engine answered, how many parts of a windowed note were
// joined, and what the fillers, the redaction step, and the seams changed.
export function buildEntryDiagnostics(record) {
  const source = record?.diagnostics ?? {};
  return Object.freeze({
    engineName: source.engineName ?? record?.transcript?.engineName ?? 'unknown',
    segmentCount: source.segmentCount ?? 0,
    fillerRemovedCount: source.fillerRemovedCount ?? 0,
    redactionAppliedCount: source.redactionAppliedCount ?? 0,
    seamTrimmedCount: source.seamTrimmedCount ?? 0,
    seamKeepBothCount: source.seamKeepBothCount ?? 0,
    windowCount: source.windowCount ?? null,
  });
}

export function buildDiagnosticFacts(diagnostics) {
  return [
    { label: 'Engine', value: diagnostics.engineName },
    { label: 'Segments', value: String(diagnostics.segmentCount) },
    { label: 'Fillers removed', value: String(diagnostics.fillerRemovedCount) },
    { label: 'Redacted spans', value: String(diagnostics.redactionAppliedCount) },
    { label: 'Seam trims', value: String(diagnostics.seamTrimmedCount) },
    { label: 'Seams kept', value: String(diagnostics.seamKeepBothCount) },
    { label: 'Windows', value: diagnostics.windowCount === null ? 'single clip' : String(diagnostics.windowCount) },
  ];
}

export function buildEntryView(record) {
  const text = normaliseWhitespace(record?.transcript?.text ?? '');
  const findings = record?.grammar?.findings ?? [];
  const wordCount = countWords(text);
  const createdAt = String(record?.createdAt ?? '');
  const diagnostics = buildEntryDiagnostics(record);
  const engineStatus = buildEngineStatus(diagnostics.engineName);
  const segments = (record?.transcript?.segments ?? []).map((segment) => ({
    at: formatOffset(segment.startMs),
    confidence: segment.confidence ?? null,
    text: normaliseWhitespace(segment.text),
  }));
  return Object.freeze({
    id: record?.id ?? '',
    title: record?.title ?? 'Untitled note',
    preface: record?.preface ?? '',
    dateLabel: createdAt.slice(0, 10),
    timeLabel: createdAt.slice(11, 19),
    wordCount,
    wordsLabel: `${wordCount} ${wordCount === 1 ? 'word' : 'words'}`,
    emptyText: text.length === 0,
    reviewSuggested: Boolean(record?.transcript?.reviewSuggested),
    engineStatus,
    diagnostics,
    lines: describeTranscriptLines(text, findings),
    downloads: buildDownloads(record?.id ?? ''),
    details: {
      rawText: segments.map((segment) => segment.text).join(' '),
      segments,
      facts: buildAudioFacts(record?.audio ?? {}),
      findings: buildFindingNotes(findings),
      diagnostics: buildDiagnosticFacts(diagnostics),
    },
  });
}

export function buildEntryViews(records) {
  return (records ?? []).map(buildEntryView);
}
