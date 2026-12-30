import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { digestBytes, sha256HexSync, toHex } from '../../src/shared/content-digest.js';

// The digest names the exact bytes of a wave file, so the plain arithmetic and
// the platform call have to answer with the same hex string on every input.

function nodeDigest(bytes) {
  return createHash('sha256').update(Buffer.from(bytes)).digest('hex');
}

function sampleBytes(length) {
  const bytes = new Uint8Array(length);
  for (let index = 0; index < length; index += 1) bytes[index] = (index * 31 + 7) % 251;
  return bytes;
}

test('the plain digest matches the platform digest on every block boundary', () => {
  const text = (value) => new TextEncoder().encode(value);
  const samples = [
    new Uint8Array(0),
    text('abc'),
    text('a note about the mortgage'),
    sampleBytes(55),
    sampleBytes(56),
    sampleBytes(63),
    sampleBytes(64),
    sampleBytes(65),
    sampleBytes(1000),
    sampleBytes(70001),
  ];
  for (const sample of samples) {
    assert.equal(sha256HexSync(sample), nodeDigest(sample), `length ${sample.length}`);
  }
});

test('every byte reads as two hex digits', () => {
  assert.equal(toHex(new Uint8Array([0, 5, 16, 255])), '000510ff');
  assert.equal(toHex(new Uint8Array(0)), '');
});

test('the digest reads the platform call when the browser offers it', async () => {
  const sample = new TextEncoder().encode('a note');
  const stub = { digest: async () => new Uint8Array([0xab, 0xcd]).buffer };
  const answer = await digestBytes(sample, { subtle: stub });
  assert.equal(answer.method, 'platform');
  assert.equal(answer.digest, 'abcd');
});

test('the digest falls back to the plain arithmetic when the platform call refuses', async () => {
  const sample = new TextEncoder().encode('a note about the bank');
  const refused = { digest: async () => { throw new Error('refused'); } };
  const answer = await digestBytes(sample, { subtle: refused });
  assert.equal(answer.method, 'fallback');
  assert.equal(answer.digest, nodeDigest(sample));
});

test('the digest answers the same hex string through either path', async () => {
  const sample = sampleBytes(2048);
  const answer = await digestBytes(sample);
  assert.equal(answer.digest, nodeDigest(sample));
  assert.equal(answer.digest, sha256HexSync(sample));
});
