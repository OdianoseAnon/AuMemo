// A word list in the shape that a local speech runtime writes with its full
// JSON output. A piece that opens with a space starts a new word, and a
// special token such as a time mark carries no word and no confidence.
export function buildRuntimeTranscript() {
  return {
    systeminfo: 'stand in runtime',
    model: { type: 'base' },
    params: { model: 'models/ggml-base.en.bin', language: 'en', translate: false },
    result: { language: 'en' },
    transcription: [
      {
        timestamps: { from: '00:00:00,000', to: '00:00:02,400' },
        offsets: { from: 0, to: 2400 },
        text: ' Um, I need to call the bank.',
        tokens: [
          { text: '[_BEG_]', id: 50364, p: 1.0 },
          { text: ' Um', offsets: { from: 0, to: 400 }, id: 1001, p: 0.9 },
          { text: ',', offsets: { from: 400, to: 500 }, id: 11, p: 0.8 },
          { text: ' I', offsets: { from: 500, to: 600 }, id: 314, p: 0.95 },
          { text: ' need', offsets: { from: 600, to: 900 }, id: 1205, p: 0.9 },
          { text: ' to', offsets: { from: 900, to: 1000 }, id: 281, p: 0.95 },
          { text: ' call', offsets: { from: 1000, to: 1300 }, id: 1017, p: 0.9 },
          { text: ' the', offsets: { from: 1300, to: 1400 }, id: 262, p: 0.95 },
          { text: ' bank', offsets: { from: 1400, to: 1900 }, id: 3932, p: 0.5 },
          { text: '.', offsets: { from: 1900, to: 2000 }, id: 13, p: 0.9 },
          { text: '[_TT_240]', id: 50428, p: 1.0 },
        ],
      },
      {
        timestamps: { from: '00:00:02,400', to: '00:00:04,000' },
        offsets: { from: 2400, to: 4000 },
        text: ' The deadline is Friday.',
        tokens: [
          { text: '[_LANG_en]', id: 50259, p: 1.0 },
          { text: ' The', id: 464, p: 0.9 },
          { text: ' deadline', id: 24476, p: 0.5 },
          { text: ' is', id: 318, p: 0.9 },
          { text: ' Friday', id: 9820, p: 0.9 },
          { text: '.', id: 13, p: 0.9 },
          { text: '[_TT_400]', id: 50588, p: 1.0 },
        ],
      },
    ],
  };
}

// A word list whose only word sits under the confidence threshold, so the
// adapter reports a below threshold transcript for the window that reads it.
export function buildUnclearTranscript() {
  return {
    systeminfo: 'stand in runtime',
    model: { type: 'base' },
    params: { model: 'models/ggml-base.en.bin', language: 'en', translate: false },
    result: { language: 'en' },
    transcription: [
      {
        timestamps: { from: '00:00:00,000', to: '00:00:01,000' },
        offsets: { from: 0, to: 1000 },
        text: ' mumble',
        tokens: [
          { text: '[_BEG_]', id: 50364, p: 1.0 },
          { text: ' mumble', offsets: { from: 0, to: 1000 }, id: 1234, p: 0.1 },
        ],
      },
    ],
  };
}
