// The capture view holds the rules that the page and the preview server share
// about a recorded note: whether a browser can record, the plain sentences that
// explain a stopped capture, and the turn from recorded sound to a wave file
// that the ingest step reads. Every function takes plain values and returns
// plain values, so a unit test reads the same result that the page shows.

const headerBytes = 44;
const bytesPerSample = 2;
const quietestNote = 'Press Record a note to try again.';

// A browser needs the recorder and a way to reach a microphone before a note can
// be made.
export function supportsCapture({ hasRecorder, hasDeviceAccess }) {
  return hasRecorder === true && hasDeviceAccess === true;
}

export function captureUnavailableSentence() {
  return 'This browser cannot reach a microphone, so the record button stays off here. Open the page in a browser that records sound.';
}

export function captureStartFailureSentence() {
  return 'The microphone did not start, so no note was recorded. Check that a microphone is available, then press Record a note again.';
}

export function captureSaveFailureSentence() {
  return 'The note could not be saved. Press Record a note to try again.';
}

const unfinishedReasons = new Map([
  ['capture.empty-body', 'A note needs recorded sound, so press Record a note and speak'],
  ['audio.duration-too-short', 'The recording was shorter than the shortest note that can be kept'],
  ['audio.size-too-large', 'The recording was larger than the largest note that can be kept'],
  ['audio.unsupported-format', 'The recording arrived in a format that the ingest step does not read'],
  ['transcription.empty-result', 'The words of the recording came back empty'],
  ['transcription.below-threshold', 'The words of the recording came back too unclear to keep'],
  ['transcription.weights-missing', 'The local speech engine needs its model file in the models folder'],
  ['transcription.runtime-failed', 'The local speech engine did not answer'],
  ['transcription.runtime-timeout', 'The local speech engine took too long to answer'],
  ['transcription.runtime-output-invalid', 'The local speech engine answered with words that could not be read'],
  ['transcription.no-engine-ready', 'No speech engine was ready to read the recording'],
  ['capture.name-taken', 'Every recording name in the same millisecond was taken'],
  ['capture.write-failed', 'The recording could not be written to the data folder'],
  ['worker.unreachable', 'The speech worker did not answer'],
  ['worker.manifest-mismatch', 'The parts of the note did not add up to the note that was recorded'],
  ['worker.window-mismatch', 'A part of the note did not arrive whole'],
  ['worker.windows-missing', 'A part of the note did not reach the worker'],
  ['worker.job-missing', 'The speech worker lost the note halfway'],
  ['worker.route-missing', 'The speech worker holds no path for the page to call'],
]);

// A capture that stops before it finishes answers with one sentence that says
// why, and names the kept recording when one stays in the recordings folder.
export function unfinishedReason(code) {
  return unfinishedReasons.get(code) ?? 'The note could not be finished';
}

export function captureUnfinishedSentence(code, keptFileName = null) {
  const reason = unfinishedReason(code);
  if (!keptFileName) return `${reason}, so nothing was saved. ${quietestNote}`;
  return `${reason}. The recording stays in the recordings folder as ${keptFileName}.`;
}

// A note that reaches the vault has not reached a record yet, so the page says
// where the clip sits and what the speech worker is doing with it.
export function noteVaultedSentence() {
  return 'The note is kept in this browser. Sending it to the speech worker now.';
}

export function uploadProgressSentence(sentCount, windowCount) {
  return `Sent part ${sentCount} of ${windowCount} of the note to the speech worker.`;
}

export function uploadRetrySentence(attemptNumber, maxAttempts) {
  return `The speech worker did not answer, so the page tries once more. Try ${attemptNumber} of ${maxAttempts}.`;
}

// The engine readout names the engine that answered in words that a person can
// read at a glance. The local engine and the scripted fallback get their own
// labels, and any other name stays honest instead of guessing.
export function buildEngineStatus(engineName) {
  const name = typeof engineName === 'string' ? engineName.trim().toLowerCase() : '';
  if (name === 'local-speech') {
    return Object.freeze({
      kind: 'local',
      label: 'Local speech engine',
      detail: 'The local speech engine read the words of this note.',
    });
  }
  if (name.startsWith('scripted')) {
    return Object.freeze({
      kind: 'sample',
      label: 'Sample transcript',
      detail: 'The scripted fallback wrote the words of this note, so they are a sample rather than your speech.',
    });
  }
  return Object.freeze({
    kind: 'unknown',
    label: 'Engine not stated',
    detail: 'The record does not say which engine read the words of this note.',
  });
}

// Before a note starts, one plain sentence names the engine that will answer
// and why. A missing model file keeps the sample transcript, and a model file
// without its runtime means the local engine cannot start.
export function buildEngineReadiness(presence) {
  const modelWeightsPresent = presence?.modelWeightsPresent === true;
  const runtimePresent = presence?.runtimePresent === true;
  if (!modelWeightsPresent) {
    return Object.freeze({
      kind: 'sample',
      label: 'Sample transcript in use',
      sentence: 'Sample transcript in use, because the models folder holds no model file for the local speech engine.',
    });
  }
  if (!runtimePresent) {
    return Object.freeze({
      kind: 'unavailable',
      label: 'Local speech engine cannot start',
      sentence: 'Local speech engine cannot start, because the model file is in the models folder but the speech runtime is not on this machine.',
    });
  }
  return Object.freeze({
    kind: 'ready',
    label: 'Local speech engine ready',
    sentence: 'Local speech engine ready, because the model file is in the models folder and the speech runtime is on this machine.',
  });
}

export function noteFinishedSentence(engineName) {
  const status = buildEngineStatus(engineName);
  return `Saved the note. ${status.detail} The speech worker let go of its copy.`;
}

export function noteWaitingSentence(code, keptFileName = null) {
  const reason = unfinishedReason(code);
  if (!keptFileName) return `${reason}. The browser keeps the note, so press Try this note again to send it once more.`;
  return `${reason}. The browser keeps the note, and the recordings folder holds ${keptFileName}. Press Try this note again.`;
}

export function clipDeletedSentence() {
  return 'The browser copy of that note is gone.';
}

export function clipMissingSentence() {
  return 'This browser holds no copy of that note.';
}

export function vaultVolatileSentence() {
  return 'This browser cannot keep a note across a reload, so a copy stays only until the page closes.';
}

export function keptClipSentence(fileName) {
  return `The recordings folder holds ${fileName}, and no record names it. This browser holds no copy to send again.`;
}

export function workerUnreachableSentence() {
  return 'The speech worker did not answer.';
}

// Average every channel into one track, so a stereo microphone still lands as
// one mono wave file.
export function mixChannels(channels) {
  if (channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return channels[0];
  const length = Math.min(...channels.map((channel) => channel.length));
  const mixed = new Float32Array(length);
  for (let index = 0; index < length; index += 1) {
    let total = 0;
    for (const channel of channels) total += channel[index];
    mixed[index] = total / channels.length;
  }
  return mixed;
}

// Turn one track of samples between minus one and one into the sixteen bit wave
// file that the ingest step reads the header of.
export function encodeWavBytes(samples, sampleRateHz) {
  const dataSize = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(headerBytes + dataSize);
  const view = new DataView(buffer);
  const writeText = (offset, text) => {
    for (let index = 0; index < text.length; index += 1) view.setUint8(offset + index, text.charCodeAt(index));
  };
  writeText(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeText(8, 'WAVE');
  writeText(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRateHz, true);
  view.setUint32(28, sampleRateHz * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeText(36, 'data');
  view.setUint32(40, dataSize, true);
  for (let index = 0; index < samples.length; index += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[index]));
    view.setInt16(headerBytes + index * bytesPerSample, Math.round(clamped * 32767), true);
  }
  return new Uint8Array(buffer);
}
