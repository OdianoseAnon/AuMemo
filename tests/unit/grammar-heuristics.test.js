import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseGrammar, listFindingCodes, summariseFindings } from '../../src/text/grammar-heuristics.js';

test('a well formed transcript raises no findings', () => {
  const analysis = analyseGrammar('I need to call the bank tomorrow. The deadline is Friday.');
  assert.deepEqual(analysis.findings, []);
  assert.deepEqual(analysis.summary, { total: 0, warnings: 0, info: 0 });
});

test('each heuristic reports its own code', () => {
  const analysis = analyseGrammar('i think the the plan is clear and this note runs on');
  const codes = listFindingCodes(analysis);
  assert.ok(codes.includes('missing-terminal-punctuation'));
  assert.ok(codes.includes('lowercase-start'));
  assert.ok(codes.includes('repeated-word'));
  const repeated = analysis.findings.find((finding) => finding.code === 'repeated-word');
  assert.equal(repeated.position, 12);
  assert.equal(repeated.severity, 'warning');
});

test('whitespace runs and long sentences are reported as info', () => {
  const filler = Array.from({ length: 40 }, () => 'plan').join(' ');
  const analysis = analyseGrammar(`The note  holds ${filler}.`);
  const codes = listFindingCodes(analysis);
  assert.ok(codes.includes('double-space'));
  assert.ok(codes.includes('long-sentence'));
  assert.equal(analysis.findings.find((finding) => finding.code === 'double-space').severity, 'info');
  assert.equal(analysis.findings.find((finding) => finding.code === 'long-sentence').severity, 'info');
});

test('findings are ordered by position and then by code', () => {
  const analysis = analyseGrammar('the the plan?  and then');
  const positions = analysis.findings.map((finding) => finding.position);
  assert.deepEqual(positions, [...positions].sort((left, right) => left - right));
});

test('an empty transcript is a single warning', () => {
  const analysis = analyseGrammar('');
  assert.equal(analysis.findings.length, 1);
  assert.equal(analysis.findings[0].code, 'empty-text');
  assert.deepEqual(analysis.summary, { total: 1, warnings: 1, info: 0 });
  assert.equal(summariseFindings(analysis.findings).warnings, 1);
});
