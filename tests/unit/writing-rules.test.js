import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Every tracked page answers to the writing rules in decision 0001. The scan
// reads the pages that git tracks, so a working note in the ignored folder
// never enters the check, and a stray bracket or an over long line fails the
// suite before it reaches a review.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lineLimit = 80;
const trackedPattern = '*.md';

// A folder name such as node_modules is a real path, so the scan steps over
// it. Any other underscore, bracket, or parenthesis in prose is a finding.
const allowedIdentifiers = ['node_modules'];

// Praise tells a reader nothing that can be checked, and no outside tool is
// named as the author of a file.
const praiseWords = [
  'best-in-class', 'blazing', 'comprehensive', 'cutting-edge', 'delve', 'effortless',
  'elevate', 'empower', 'game-changing', 'intuitive', 'leverage', 'meticulous',
  'meticulously', 'powerful', 'revolutionary', 'robust', 'seamless', 'sleek',
  'state-of-the-art', 'streamline', 'supercharge', 'unlock', 'utilize', 'vibrant',
  'world-class',
];
const toolNames = [
  'ai assistant', 'anthropic', 'chatgpt', 'claude', 'cline', 'copilot', 'gemini',
  'gpt', 'language model', 'llm', 'openai',
];

function listTrackedPages() {
  const output = execFileSync('git', ['ls-files', '--', trackedPattern], { cwd: repoRoot, encoding: 'utf8' });
  return output.split('\n').map((line) => line.trim()).filter(Boolean);
}

function readPage(file) {
  return readFileSync(path.join(repoRoot, file), 'utf8').split(/\r?\n/);
}

// A fenced block and an indented block hold code, and an inline command sits
// between backticks, so none of the three carries prose.
function listProseLines(lines) {
  const prose = [];
  let insideFence = false;
  lines.forEach((line, index) => {
    if (/^\s*(```|~~~)/.test(line)) {
      insideFence = !insideFence;
      return;
    }
    if (insideFence || /^( {4,}|\t)\S/.test(line)) return;
    prose.push({ number: index + 1, text: line.replace(/`[^`]*`/g, '') });
  });
  return prose;
}

function findWords(text, words) {
  const lower = text.toLowerCase();
  return words.filter((word) => new RegExp(`(^|[^a-z])${word}([^a-z]|$)`).test(lower));
}

function findLongLines(file, lines) {
  return lines
    .map((line, index) => ({ number: index + 1, length: line.length }))
    .filter((entry) => entry.length > lineLimit)
    .map((entry) => `${file}:${entry.number} holds ${entry.length} characters`);
}

function findTrailingSpace(file, lines) {
  return lines
    .map((line, index) => ({ number: index + 1, line }))
    .filter((entry) => /[ \t]+$/.test(entry.line))
    .map((entry) => `${file}:${entry.number} ends in whitespace`);
}

function findBlankRuns(file, lines) {
  const found = [];
  let run = 0;
  lines.forEach((line, index) => {
    run = line.trim() === '' ? run + 1 : 0;
    if (run === 2) found.push(`${file}:${index + 1} follows another blank line`);
  });
  return found;
}

function findMarks(file, lines) {
  const found = [];
  for (const { number, text } of listProseLines(lines)) {
    let cleaned = text;
    for (const identifier of allowedIdentifiers) cleaned = cleaned.split(identifier).join('');
    const marks = cleaned.match(/[[\]()_]/g);
    if (marks) found.push(`${file}:${number} holds ${[...new Set(marks)].join(' ')} in prose`);
  }
  return found;
}

function findBannedWords(file, lines) {
  const found = [];
  for (const { number, text } of listProseLines(lines)) {
    for (const word of findWords(text, praiseWords)) found.push(`${file}:${number} carries the word ${word}`);
    for (const name of findWords(text, toolNames)) found.push(`${file}:${number} names the tool ${name}`);
  }
  return found;
}

function scanPages(check) {
  return listTrackedPages().flatMap((file) => check(file, readPage(file)));
}

test('every tracked page wraps each line inside eighty characters', () => {
  assert.deepEqual(scanPages(findLongLines), []);
});

test('no tracked page carries trailing whitespace or stacked blank lines', () => {
  assert.deepEqual(scanPages(findTrailingSpace), []);
  assert.deepEqual(scanPages(findBlankRuns), []);
});

test('no tracked page carries a bracket, a parenthesis, or an underscore in prose', () => {
  assert.deepEqual(scanPages(findMarks), []);
});

test('no tracked page carries a word of praise or names an outside tool', () => {
  assert.deepEqual(scanPages(findBannedWords), []);
});

test('the scan reads past inline commands, code blocks, and the guarded folder name', () => {
  const allowed = [
    'Run `npm run preview` and read `docs/coding-standards.md` first.',
    '',
    '    const value = values[index];',
    '',
    '```',
    'const nested = list[0];',
    '```',
    '',
    'The folder node_modules stays ignored.',
  ];
  assert.deepEqual(findMarks('sample-page.md', allowed), []);
  assert.deepEqual(findBannedWords('sample-page.md', allowed), []);
  assert.deepEqual(findMarks('sample-page.md', ['A stray (remark) fails the scan.']), [
    'sample-page.md:1 holds ( ) in prose',
  ]);
});
