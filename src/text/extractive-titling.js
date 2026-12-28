import { defaultSettings } from '../settings/config.js';
import { capitaliseFirstLetter, normaliseWhitespace, splitIntoSentences, tokeniseWords } from '../shared/text-utils.js';

function roundScore(score) {
  return Math.round(score * 100000) / 100000;
}

export function isCandidateToken(token, settings = defaultSettings) {
  if (token.length < settings.titling.minimumTokenLength) return false;
  if (/^[0-9]+$/.test(token)) return false;
  return !settings.titling.stopWords.includes(token);
}

export function buildTokenStatistics(text, settings = defaultSettings) {
  const sentences = splitIntoSentences(normaliseWhitespace(text));
  const statistics = new Map();
  sentences.forEach((sentence, sentenceIndex) => {
    const seenInSentence = new Set();
    for (const token of tokeniseWords(sentence.text)) {
      const lower = token.value.toLowerCase();
      if (!isCandidateToken(lower, settings)) continue;
      let entry = statistics.get(lower);
      if (!entry) {
        entry = { token: lower, original: token.value, frequency: 0, sentenceCount: 0, firstSentence: sentenceIndex };
        statistics.set(lower, entry);
      }
      entry.frequency += 1;
      if (!seenInSentence.has(lower)) {
        seenInSentence.add(lower);
        entry.sentenceCount += 1;
      }
    }
  });
  return { sentences, tokens: [...statistics.values()] };
}

export function rankTopicTokens(text, settings = defaultSettings) {
  const { sentences, tokens } = buildTokenStatistics(text, settings);
  const sentenceTotal = Math.max(sentences.length, 1);
  const tokenTotal = tokens.reduce((total, token) => total + token.frequency, 0) || 1;
  const ranked = tokens.map((token) => {
    const termFrequency = token.frequency / tokenTotal;
    const topicSpread = token.sentenceCount / sentenceTotal;
    const positionWeight = settings.titling.positionDecay ** token.firstSentence;
    return { ...token, score: termFrequency * (1 + topicSpread) * positionWeight };
  });
  ranked.sort((left, right) => (
    right.score - left.score
    || left.firstSentence - right.firstSentence
    || left.token.localeCompare(right.token)
  ));
  return { ranked, sentences };
}

function selectTitleTokens(ranked, settings) {
  return ranked
    .slice(0, settings.titling.titleWordCount)
    .sort((left, right) => left.firstSentence - right.firstSentence || left.token.localeCompare(right.token));
}

function selectPrefaceSentences(ranked, sentences, settings) {
  const weights = new Map(ranked.map((token) => [token.token, token.score]));
  const scored = sentences.map((sentence, sentenceIndex) => {
    const words = tokeniseWords(sentence.text).map((word) => word.value.toLowerCase());
    const candidates = [...new Set(words.filter((word) => weights.has(word)))];
    const total = candidates.reduce((sum, word) => sum + weights.get(word), 0);
    const score = words.length === 0 ? 0 : total / Math.sqrt(words.length);
    return { sentenceIndex, text: sentence.text, score: roundScore(score), candidateCount: candidates.length };
  });
  return [...scored]
    .sort((left, right) => right.score - left.score || left.sentenceIndex - right.sentenceIndex)
    .slice(0, settings.titling.prefaceSentenceCount)
    .sort((left, right) => left.sentenceIndex - right.sentenceIndex);
}

function describeToken(token) {
  return {
    token: token.token,
    score: roundScore(token.score),
    frequency: token.frequency,
    sentenceCount: token.sentenceCount,
    firstSentence: token.firstSentence,
  };
}

export function buildTitle(text, settings = defaultSettings) {
  const { ranked } = rankTopicTokens(text, settings);
  const chosen = selectTitleTokens(ranked, settings);
  const words = chosen.map((token) => token.original.toLowerCase());
  return {
    title: words.length === 0 ? 'Untitled note' : capitaliseFirstLetter(words.join(' ')),
    tokens: chosen.map(describeToken),
  };
}

export function buildPreface(text, settings = defaultSettings) {
  const { ranked, sentences } = rankTopicTokens(text, settings);
  const chosen = selectPrefaceSentences(ranked, sentences, settings);
  return { preface: chosen.map((entry) => entry.text).join(' '), sentences: chosen };
}

export function generateExtractive(text, settings = defaultSettings) {
  const { ranked, sentences } = rankTopicTokens(text, settings);
  const titleTokens = selectTitleTokens(ranked, settings);
  const prefaceSentences = selectPrefaceSentences(ranked, sentences, settings);
  const words = titleTokens.map((token) => token.original.toLowerCase());
  return {
    title: words.length === 0 ? 'Untitled note' : capitaliseFirstLetter(words.join(' ')),
    preface: prefaceSentences.map((entry) => entry.text).join(' '),
    titleTokens: titleTokens.map(describeToken),
    prefaceSentences,
    rankings: {
      tokens: ranked.slice(0, 10).map(describeToken),
      sentences: sentences.length,
    },
    statistics: { sentenceCount: sentences.length, candidateTokenCount: ranked.length },
  };
}
