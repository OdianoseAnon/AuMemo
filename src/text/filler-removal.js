import { defaultSettings } from '../settings/config.js';
import { capitaliseFirstLetter, tokeniseWords } from '../shared/text-utils.js';

export function buildFillerPhraseList(settings = defaultSettings) {
  const phrases = [...settings.fillers.phrases, ...settings.fillers.words]
    .map((phrase) => String(phrase).toLowerCase().trim())
    .filter((phrase) => phrase.length > 0);
  const unique = [...new Set(phrases)];
  unique.sort((left, right) => {
    const wordDelta = right.split(' ').length - left.split(' ').length;
    return wordDelta !== 0 ? wordDelta : left.localeCompare(right);
  });
  return unique;
}

function matchesPhraseAt(tokens, startIndex, phraseWords) {
  if (startIndex + phraseWords.length > tokens.length) return false;
  for (let offset = 0; offset < phraseWords.length; offset += 1) {
    if (tokens[startIndex + offset].value.toLowerCase() !== phraseWords[offset]) return false;
  }
  return true;
}

function collapsePunctuationRun(match) {
  const group = match.replace(/\s+/g, '');
  if (group.includes('!')) return '!';
  if (group.includes('?')) return '?';
  if (group.includes('.')) return '.';
  if (group.includes(';')) return ';';
  if (group.includes(':')) return ':';
  return group[0];
}

export function tidyAfterRemoval(text) {
  let result = String(text ?? '').replace(/\s+/g, ' ');
  result = result.replace(/\s+([,.;:!?])/g, '$1');
  result = result.replace(/[.,;:!?](?:\s*[.,;:!?])+/g, collapsePunctuationRun);
  result = result.replace(/^[\s,;:.-]+/, '').trim();
  result = result.replace(/([.!?]\s+)([a-z])/g, (match, punctuation, letter) => punctuation + letter.toUpperCase());
  return capitaliseFirstLetter(result);
}

export function removeFillers(text, settings = defaultSettings) {
  const source = String(text ?? '');
  const tokens = tokeniseWords(source);
  const phrases = buildFillerPhraseList(settings).map((phrase) => ({ phrase, words: phrase.split(' ') }));
  const spans = [];
  const removals = [];
  let index = 0;
  while (index < tokens.length) {
    const matched = phrases.find((candidate) => matchesPhraseAt(tokens, index, candidate.words));
    if (!matched) {
      index += 1;
      continue;
    }
    const firstToken = tokens[index];
    const lastToken = tokens[index + matched.words.length - 1];
    const from = firstToken.index;
    const to = lastToken.index + lastToken.value.length;
    spans.push({ from, to });
    removals.push({ phrase: matched.phrase, position: from, original: source.slice(from, to), wordCount: matched.words.length });
    index += matched.words.length;
  }
  let cleaned = '';
  let cursor = 0;
  for (const span of spans) {
    cleaned += source.slice(cursor, span.from);
    cursor = span.to;
  }
  cleaned += source.slice(cursor);
  return Object.freeze({
    text: tidyAfterRemoval(cleaned),
    removals,
    removedCount: removals.length,
    removedWordCount: removals.reduce((total, removal) => total + removal.wordCount, 0),
  });
}
