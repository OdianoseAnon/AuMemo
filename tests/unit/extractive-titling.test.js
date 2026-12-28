import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPreface,
  buildTitle,
  buildTokenStatistics,
  generateExtractive,
  isCandidateToken,
  rankTopicTokens,
} from '../../src/text/extractive-titling.js';
import { defaultSettings } from '../../src/settings/config.js';

const note = 'Call the bank about the mortgage rate. The mortgage letter sets a deadline. The bank closes the mortgage file on Friday.';

test('token statistics count frequency and sentence spread', () => {
  const { sentences, tokens } = buildTokenStatistics(note);
  assert.equal(sentences.length, 3);
  const mortgage = tokens.find((token) => token.token === 'mortgage');
  assert.equal(mortgage.frequency, 3);
  assert.equal(mortgage.sentenceCount, 3);
  assert.equal(mortgage.firstSentence, 0);
  assert.equal(mortgage.original, 'mortgage');
});

test('topic weighting ranks a repeated term above a single mention', () => {
  const { ranked } = rankTopicTokens(note);
  assert.equal(ranked[0].token, 'mortgage');
  assert.ok(ranked[0].score > ranked[ranked.length - 1].score);
  const bank = ranked.find((token) => token.token === 'bank');
  assert.equal(bank.sentenceCount, 2);
});

test('short words, digits, and stop words never enter the ranking', () => {
  const { ranked } = rankTopicTokens(note);
  const excluded = ranked.filter((token) => !isCandidateToken(token.token, defaultSettings));
  assert.deepEqual(excluded, []);
  assert.equal(isCandidateToken('the', defaultSettings), false);
  assert.equal(isCandidateToken('2026', defaultSettings), false);
  assert.equal(isCandidateToken('plan', defaultSettings), true);
});

test('the title takes the strongest topic words in reading order', () => {
  const { title, tokens } = buildTitle(note, defaultSettings);
  assert.equal(title, 'Bank call mortgage rate');
  assert.equal(tokens.length, defaultSettings.titling.titleWordCount);
  assert.equal(tokens[0].token, 'bank');
  assert.equal(tokens.some((token) => token.token === 'mortgage'), true);
});

test('the title and preface are stable across repeated runs', () => {
  assert.equal(buildTitle(note).title, buildTitle(note).title);
  assert.equal(buildPreface(note).preface, buildPreface(note).preface);
});

test('the preface keeps the sentences that carry the topic', () => {
  const { preface, sentences } = buildPreface(note, defaultSettings);
  assert.equal(sentences.length, defaultSettings.titling.prefaceSentenceCount);
  assert.ok(preface.includes('mortgage'));
  assert.deepEqual(sentences.map((sentence) => sentence.sentenceIndex), [...sentences.map((sentence) => sentence.sentenceIndex)].sort((a, b) => a - b));
});

test('generateExtractive returns the title, preface, and rankings together', () => {
  const result = generateExtractive(note, defaultSettings);
  assert.equal(result.title, buildTitle(note).title);
  assert.equal(result.preface, buildPreface(note).preface);
  assert.equal(result.statistics.sentenceCount, 3);
  assert.ok(result.rankings.tokens.length > 0);
  assert.equal(result.rankings.tokens[0].token, 'mortgage');
  assert.equal(result.titleTokens.some((token) => token.token === 'mortgage'), true);
});

test('an empty note falls back to a stable title', () => {
  const result = generateExtractive('', defaultSettings);
  assert.equal(result.title, 'Untitled note');
  assert.equal(result.preface, '');
  assert.equal(result.statistics.candidateTokenCount, 0);
});
