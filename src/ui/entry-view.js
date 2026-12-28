import { normaliseWhitespace, splitIntoSentences, tokeniseWords } from '../shared/text-utils.js';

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

export function buildEntryView(record) {
  const text = normaliseWhitespace(record?.transcript?.text ?? '');
  const findings = record?.grammar?.findings ?? [];
  const wordCount = countWords(text);
  const createdAt = String(record?.createdAt ?? '');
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
    lines: describeTranscriptLines(text, findings),
    downloads: buildDownloads(record?.id ?? ''),
    details: {
      rawText: segments.map((segment) => segment.text).join(' '),
      segments,
      facts: buildAudioFacts(record?.audio ?? {}),
      findings: buildFindingNotes(findings),
    },
  });
}

export function buildEntryViews(records) {
  return (records ?? []).map(buildEntryView);
}
