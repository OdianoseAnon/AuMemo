import { defaultSettings } from '../settings/config.js';
import { normaliseWhitespace, tokeniseWords } from '../shared/text-utils.js';

// Two windows of one note share the sound at the seam, so their transcripts
// share the words that the shared sound carries. This module measures the words
// at the seam with a token edit distance: a small distance trims the repeated
// words of the later window, and a large distance keeps both windows whole, so
// an unclear engine never loses a phrase that only one window heard.

export function tokenEditDistance(left, right) {
  const rows = left.length + 1;
  const columns = right.length + 1;
  let previous = Array.from({ length: columns }, (unused, index) => index);
  for (let row = 1; row < rows; row += 1) {
    const current = [row];
    for (let column = 1; column < columns; column += 1) {
      const cost = left[row - 1] === right[column - 1] ? 0 : 1;
      current.push(Math.min(previous[column] + 1, current[column - 1] + 1, previous[column - 1] + cost));
    }
    previous = current;
  }
  return previous[columns - 1];
}

export function editDistanceRatio(left, right) {
  const longest = Math.max(left.length, right.length);
  if (longest === 0) return 0;
  return tokenEditDistance(left, right) / longest;
}

// The overlap holds a few words per second of speech, so the shared sound names
// how many words the seam can hold.
export function overlapTokenCount({ overlapMs, settings = defaultSettings }) {
  const seconds = Math.max(0, overlapMs) / 1000;
  return Math.round(seconds * settings.windows.tokensPerSecond);
}

const lowerWords = (tokens) => tokens.map((token) => token.value.toLowerCase());

export function mergeSeamText({ previousText, nextText, settings = defaultSettings }) {
  const piece = normaliseWhitespace(nextText);
  const count = overlapTokenCount({ overlapMs: settings.windows.overlapMs, settings });
  const previousWords = lowerWords(tokeniseWords(previousText));
  const nextTokens = tokeniseWords(piece);
  if (count === 0 || piece.length === 0) {
    return Object.freeze({ text: piece, decision: 'keep-both', droppedWordCount: 0, ratio: 1 });
  }
  if (previousWords.length < count || nextTokens.length < count) {
    return Object.freeze({ text: piece, decision: 'keep-both', droppedWordCount: 0, ratio: 1 });
  }
  const tail = previousWords.slice(previousWords.length - count);
  const head = lowerWords(nextTokens.slice(0, count));
  const ratio = Math.round(editDistanceRatio(tail, head) * 1000) / 1000;
  if (ratio > settings.windows.seamEditRatio) {
    return Object.freeze({ text: piece, decision: 'keep-both', droppedWordCount: 0, ratio });
  }
  const rest = nextTokens[count];
  const text = rest ? normaliseWhitespace(piece.slice(rest.index)) : '';
  return Object.freeze({ text, decision: 'trimmed', droppedWordCount: count, ratio });
}

// Every window is already transcribed and its segment times sit inside the
// window, so the merge reads the windows in order, joins their words at each
// seam, and moves the segment times onto the clock of the whole note.
export function mergeWindowTranscripts({ windows = [], settings = defaultSettings } = {}) {
  const ordered = [...windows].sort((left, right) => left.index - right.index);
  const segments = [];
  const lowConfidence = [];
  let text = '';
  let trimmedCount = 0;
  let keepBothCount = 0;
  let confidenceTotal = 0;
  let confidenceCount = 0;
  let wordTotal = 0;
  for (const entry of ordered) {
    const transcript = entry.transcript;
    const piece = normaliseWhitespace(transcript?.text ?? '');
    if (piece.length > 0) {
      if (text.length === 0) {
        text = piece;
      } else {
        const merged = mergeSeamText({ previousText: text, nextText: piece, settings });
        if (merged.decision === 'trimmed') trimmedCount += 1;
        else keepBothCount += 1;
        text = normaliseWhitespace(`${text} ${merged.text}`);
      }
    }
    for (const segment of transcript?.segments ?? []) {
      segments.push({
        index: segments.length,
        text: segment.text,
        startMs: segment.startMs + entry.startMs,
        endMs: segment.endMs + entry.startMs,
        confidence: segment.confidence,
      });
      for (const word of segment.words ?? []) {
        wordTotal += 1;
        if (word.lowConfidence) lowConfidence.push(word.text);
      }
      confidenceTotal += segment.confidence ?? 0;
      confidenceCount += 1;
    }
  }
  const lowConfidenceRatio = wordTotal === 0 ? 0 : Math.round((lowConfidence.length / wordTotal) * 1000) / 1000;
  const confidenceAverage = confidenceCount === 0 ? 0 : Math.round((confidenceTotal / confidenceCount) * 1000) / 1000;
  return Object.freeze({
    engineName: ordered[0]?.transcript?.engineName ?? 'unknown',
    text,
    segments,
    lowConfidence,
    lowConfidenceRatio,
    confidenceAverage,
    reviewSuggested: lowConfidenceRatio > settings.transcription.maxLowConfidenceRatio,
    seam: Object.freeze({ windowCount: ordered.length, trimmedCount, keepBothCount }),
  });
}
