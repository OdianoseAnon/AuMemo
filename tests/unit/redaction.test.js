import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultSettings, loadSettings } from '../../src/settings/config.js';
import { AppError } from '../../src/shared/app-error.js';
import { compileRedactionPatterns, redactSegments, redactText } from '../../src/text/redaction.js';

// The redaction step replaces every configured pattern with a plain phrase, so
// an address or a long number never leaves the worker inside the words of a
// note, and the counts travel with the record.

test('the configured patterns take the address, the phone number, and the long number out', () => {
  const result = redactText('Write to ada@example.com or call 555 123 4567 about the bill tomorrow.');
  assert.equal(result.text.includes('ada@example.com'), false);
  assert.equal(result.text.includes('555 123 4567'), false);
  assert.match(result.text, /removed email address/);
  assert.match(result.text, /removed phone number/);
  assert.equal(result.appliedCount, 2);
  assert.deepEqual(result.patternIds, ['email', 'phone']);
  assert.match(result.text, /about the bill tomorrow/);
});

test('a long number without spaces answers with its own phrase', () => {
  const result = redactText('The account holds 123456789 today.');
  assert.match(result.text, /removed long number/);
  assert.equal(result.appliedCount, 1);
  assert.deepEqual(result.patternIds, ['long-number']);
});

test('words without a configured pattern stay exactly as they were said', () => {
  const result = redactText('Call the bank about the mortgage on Friday.');
  assert.equal(result.text, 'Call the bank about the mortgage on Friday.');
  assert.equal(result.appliedCount, 0);
  assert.deepEqual(result.patternIds, []);
  assert.equal(redactText(undefined).text, '');
});

test('each segment of a transcript takes the same replacement and reports its pattern', () => {
  const segments = [
    { index: 0, text: 'Mail ada@example.com tonight.', startMs: 0, endMs: 1000, confidence: 0.9 },
    { index: 1, text: 'Call 555 123 4567 from the desk.', startMs: 1000, endMs: 2000, confidence: 0.8 },
  ];
  const result = redactSegments(segments, defaultSettings);
  assert.deepEqual(result.segments.map((segment) => segment.text), [
    'Mail removed email address tonight.',
    'Call removed phone number from the desk.',
  ]);
  assert.deepEqual(result.patternIds, ['email', 'phone']);
  assert.equal(result.segments[0].startMs, 0);
  assert.equal(result.segments[1].confidence, 0.8);
});

test('a pattern that cannot compile stops the step with one named failure', () => {
  const settings = loadSettings({
    redaction: { patterns: [{ id: 'broken', expression: '(', placeholder: 'removed' }] },
  });
  assert.throws(() => compileRedactionPatterns(settings), (error) => {
    assert.ok(error instanceof AppError);
    assert.equal(error.code, 'redaction.pattern-invalid');
    assert.equal(error.details.pattern, 'broken');
    return true;
  });
});
