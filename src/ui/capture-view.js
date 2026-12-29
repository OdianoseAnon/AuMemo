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
]);

// A capture that stops before it finishes answers with one sentence that says
// why, and names the kept recording when one stays in the recordings folder.
export function captureUnfinishedSentence(code, keptFileName = null) {
  const reason = unfinishedReasons.get(code) ?? 'The note could not be finished';
  if (!keptFileName) return `${reason}, so nothing was saved. ${quietestNote}`;
  return `${reason}. The recording stays in the recordings folder as ${keptFileName}.`;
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
