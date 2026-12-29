export function buildWavBuffer({ sampleRateHz = 16000, channelCount = 1, bitsPerSample = 16, dataSizeBytes = 32000 } = {}) {
  const header = Buffer.alloc(44);
  const blockAlign = channelCount * (bitsPerSample / 8);
  const byteRate = sampleRateHz * blockAlign;
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataSizeBytes, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channelCount, 22);
  header.writeUInt32LE(sampleRateHz, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataSizeBytes, 40);
  return header;
}

// A whole wave file holds the header and the silent sample data that the header
// declares, so a step that stores the file or reads it back sees one file.
export function buildWavFile({ sampleRateHz = 16000, channelCount = 1, bitsPerSample = 16, dataSizeBytes = 32000 } = {}) {
  const header = buildWavBuffer({ sampleRateHz, channelCount, bitsPerSample, dataSizeBytes });
  return Buffer.concat([header, Buffer.alloc(dataSizeBytes)]);
}

export const errandSegments = Object.freeze([
  {
    text: 'Um, I need to call the bank about the mortgage tomorrow.',
    startMs: 0,
    endMs: 3200,
    confidence: 0.93,
    words: [
      { text: 'I', confidence: 0.95 },
      { text: 'bank', confidence: 0.6 },
      { text: 'mortgage', confidence: 0.9 },
    ],
  },
  {
    text: 'You know, the mortgage deadline is Friday.',
    startMs: 3200,
    endMs: 5200,
    confidence: 0.88,
    words: [
      { text: 'mortgage', confidence: 0.9 },
      { text: 'deadline', confidence: 0.45 },
    ],
  },
  { text: 'inaudible', startMs: 5200, endMs: 5600, confidence: 0.18, words: [] },
]);

export const noisySegments = Object.freeze([
  {
    text: 'Uh, the the plan holds  many moving parts and this note runs on without a stop',
    startMs: 0,
    endMs: 2600,
    confidence: 0.86,
    words: [
      { text: 'plan', confidence: 0.9 },
      { text: 'parts', confidence: 0.5 },
    ],
  },
]);
