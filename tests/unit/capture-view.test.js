import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWavHeader } from '../../src/audio/audio-ingest.js';
import {
  buildEngineReadiness,
  buildEngineStatus,
  captureSaveFailureSentence,
  captureStartFailureSentence,
  captureUnfinishedSentence,
  captureUnavailableSentence,
  clipDeletedSentence,
  clipMissingSentence,
  encodeWavBytes,
  keptClipSentence,
  mixChannels,
  noteFinishedSentence,
  noteVaultedSentence,
  noteWaitingSentence,
  supportsCapture,
  unfinishedReason,
  uploadProgressSentence,
  uploadRetrySentence,
  vaultVolatileSentence,
  workerUnreachableSentence,
} from '../../src/ui/capture-view.js';

// The capture view holds the rules that the page and the preview server share
// about a recorded note, so a unit test reads the same value that a person
// reads on the page.

test('a browser records a note only when the recorder and a microphone are both there', () => {
  assert.equal(supportsCapture({ hasRecorder: true, hasDeviceAccess: true }), true);
  assert.equal(supportsCapture({ hasRecorder: true, hasDeviceAccess: false }), false);
  assert.equal(supportsCapture({ hasRecorder: false, hasDeviceAccess: true }), false);
  assert.equal(supportsCapture({}), false);
});

test('the wave bytes of a recording read back through the ingest header parser', () => {
  const sampleRateHz = 16000;
  const samples = new Float32Array(sampleRateHz / 2).fill(0.25);
  const bytes = encodeWavBytes(samples, sampleRateHz);
  assert.equal(bytes.length, 44 + samples.length * 2);
  const header = parseWavHeader(Buffer.from(bytes));
  assert.equal(header.audioFormat, 1);
  assert.equal(header.channelCount, 1);
  assert.equal(header.sampleRateHz, sampleRateHz);
  assert.equal(header.bitsPerSample, 16);
  assert.equal(header.durationMs, 500);
});

test('a sample outside the range of a wave file is held at the edge', () => {
  const bytes = encodeWavBytes(new Float32Array([2, -2]), 8000);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(view.getInt16(44, true), 32767);
  assert.equal(view.getInt16(46, true), -32767);
});

test('two channels mix down to one track at their average', () => {
  const mixed = mixChannels([new Float32Array([1, 0]), new Float32Array([0, 1])]);
  assert.deepEqual([...mixed], [0.5, 0.5]);
  assert.equal(mixChannels([]).length, 0);
  const single = new Float32Array([0.4]);
  assert.equal(mixChannels([single]), single);
});

test('a stopped capture answers with one plain sentence and names the kept recording', () => {
  const kept = captureUnfinishedSentence('transcription.below-threshold', 'note-2026-12-27T09-15-00-000Z.wav');
  assert.match(kept, /too unclear to keep/);
  assert.match(kept, /recordings folder as note-2026-12-27T09-15-00-000Z\.wav/);
  const unkept = captureUnfinishedSentence('capture.empty-body');
  assert.match(unkept, /A note needs recorded sound/);
  assert.match(unkept, /nothing was saved/);
  assert.match(captureUnfinishedSentence('something.else', 'note.wav'), /could not be finished/);
});

test('a stopped local speech engine answers with its own plain sentence', () => {
  assert.match(captureUnfinishedSentence('transcription.runtime-failed', 'note.wav'), /local speech engine did not answer/);
  assert.match(captureUnfinishedSentence('transcription.weights-missing'), /model file in the models folder/);
  assert.match(captureUnfinishedSentence('transcription.runtime-output-invalid'), /words that could not be read/);
  const taken = captureUnfinishedSentence('capture.name-taken');
  assert.match(taken, /Every recording name in the same millisecond was taken/);
  assert.match(taken, /nothing was saved/);
});

test('the sentences that explain a recording speak in plain words', () => {
  const sentences = [
    captureUnavailableSentence(),
    captureStartFailureSentence(),
    captureSaveFailureSentence(),
    captureUnfinishedSentence('audio.duration-too-short', 'note.wav'),
    captureUnfinishedSentence('transcription.runtime-failed', 'note.wav'),
    captureUnfinishedSentence('transcription.runtime-timeout', 'note.wav'),
    captureUnfinishedSentence('transcription.runtime-output-invalid', 'note.wav'),
    captureUnfinishedSentence('transcription.no-engine-ready', 'note.wav'),
    captureUnfinishedSentence('capture.name-taken'),
  ];
  for (const sentence of sentences) {
    assert.equal(sentence.endsWith('.'), true);
    assert.equal(/[[\]()_]/u.test(sentence), false);
    assert.equal(sentence.length <= 200, true);
  }
});

test('the engine readout names the local engine, the scripted fallback, or an unknown engine plainly', () => {
  const local = buildEngineStatus('local-speech');
  assert.equal(local.kind, 'local');
  assert.equal(local.label, 'Local speech engine');
  assert.equal(local.detail, 'The local speech engine read the words of this note.');
  const sample = buildEngineStatus('scripted-worker');
  assert.equal(sample.kind, 'sample');
  assert.equal(sample.label, 'Sample transcript');
  assert.match(sample.detail, /scripted fallback wrote the words/);
  assert.match(sample.detail, /sample rather than your speech/);
  assert.equal(buildEngineStatus('scripted-preview').kind, 'sample');
  assert.equal(buildEngineStatus('scripted').kind, 'sample');
  const unknown = buildEngineStatus(undefined);
  assert.equal(unknown.kind, 'unknown');
  assert.equal(unknown.label, 'Engine not stated');
  for (const status of [local, sample, unknown]) {
    assert.equal(/transcribed|recognized|recorded words/iu.test(status.label), false, status.label);
    assert.equal(status.detail.endsWith('.'), true, status.detail);
    assert.equal(/[[\]()_]/u.test(status.detail), false, status.detail);
  }
});

test('the readiness sentence before a note starts names the engine and the reason in plain words', () => {
  const ready = buildEngineReadiness({ modelWeightsPresent: true, runtimePresent: true });
  assert.equal(ready.kind, 'ready');
  assert.equal(ready.label, 'Local speech engine ready');
  assert.match(ready.sentence, /^Local speech engine ready,/);
  assert.match(ready.sentence, /model file is in the models folder/);
  assert.match(ready.sentence, /speech runtime is on this machine/);
  const sample = buildEngineReadiness({ modelWeightsPresent: false, runtimePresent: true });
  assert.equal(sample.kind, 'sample');
  assert.equal(sample.label, 'Sample transcript in use');
  assert.match(sample.sentence, /^Sample transcript in use,/);
  assert.match(sample.sentence, /models folder holds no model file/);
  const unavailable = buildEngineReadiness({ modelWeightsPresent: true, runtimePresent: false });
  assert.equal(unavailable.kind, 'unavailable');
  assert.equal(unavailable.label, 'Local speech engine cannot start');
  assert.match(unavailable.sentence, /^Local speech engine cannot start,/);
  assert.match(unavailable.sentence, /speech runtime is not on this machine/);
  const sampleWithoutRuntime = buildEngineReadiness({ modelWeightsPresent: false, runtimePresent: false });
  assert.equal(sampleWithoutRuntime.kind, 'sample');
  for (const readiness of [ready, sample, unavailable]) {
    assert.equal(readiness.sentence.endsWith('.'), true);
    assert.equal(readiness.sentence.split('.').filter(Boolean).length, 1, readiness.sentence);
    assert.equal(/[[\]()_]/u.test(readiness.sentence), false, readiness.sentence);
    assert.equal(readiness.sentence.length <= 200, true, readiness.sentence);
    assert.equal(/transcribed|recognized|recorded words/iu.test(readiness.sentence), false, readiness.sentence);
  }
});

test('the vault and the speech worker speak in plain sentences at every step', () => {
  const sentences = [
    noteVaultedSentence(),
    uploadProgressSentence(2, 3),
    uploadRetrySentence(1, 3),
    noteFinishedSentence(),
    noteFinishedSentence('local-speech'),
    noteFinishedSentence('scripted-worker'),
    noteWaitingSentence('worker.unreachable'),
    noteWaitingSentence('transcription.below-threshold', 'note-2026-12-27T09-15-00-000Z.wav'),
    clipDeletedSentence(),
    clipMissingSentence(),
    vaultVolatileSentence(),
    keptClipSentence('note-2026-12-27T09-15-00-000Z.wav'),
    workerUnreachableSentence(),
  ];
  for (const sentence of sentences) {
    assert.equal(sentence.endsWith('.'), true, sentence);
    assert.equal(/[[\]()_]/u.test(sentence), false, sentence);
    assert.equal(sentence.length <= 200, true, sentence);
  }
  assert.match(uploadProgressSentence(2, 3), /part 2 of 3/);
  assert.match(uploadRetrySentence(1, 3), /Try 1 of 3/);
  assert.match(noteFinishedSentence(), /let go of its copy/);
  assert.match(noteFinishedSentence('local-speech'), /local speech engine read the words/);
  assert.match(noteFinishedSentence('scripted-worker'), /scripted fallback wrote the words/);
  assert.match(noteFinishedSentence('scripted-worker'), /sample rather than your speech/);
  assert.match(noteWaitingSentence('worker.unreachable'), /did not answer/);
  assert.match(noteWaitingSentence('worker.unreachable'), /Try this note again/);
  assert.match(noteWaitingSentence('audio.duration-too-short', 'note.wav'), /recordings folder holds note\.wav/);
  assert.match(keptClipSentence('note.wav'), /holds no copy to send again/);
  assert.equal(unfinishedReason('worker.window-mismatch'), 'A part of the note did not arrive whole');
});
