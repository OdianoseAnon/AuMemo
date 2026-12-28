import { buildRecord } from '../../src/records/record-builder.js';

export const sampleClip = Object.freeze({
  id: 'note-1',
  filePath: 'recordings/note.wav',
  format: 'wav',
  durationMs: 1500,
  sampleRateHz: 16000,
  channelCount: 1,
});

export function sampleTranscript(overrides = {}) {
  return {
    text: 'I need to call the bank.',
    engineName: 'scripted',
    confidenceAverage: 0.9,
    lowConfidenceRatio: 0,
    reviewSuggested: false,
    segments: [
      { index: 0, text: 'I need to call the bank.', startMs: 0, endMs: 1500, confidence: 0.9, words: [] },
    ],
    ...overrides,
  };
}

export function buildSampleRecord({ now = '2026-12-27T09:15:00.000Z', settings } = {}) {
  return buildRecord({
    clip: sampleClip,
    transcript: sampleTranscript(),
    grammar: { findings: [], summary: { total: 0, warnings: 0, info: 0 } },
    extractive: { title: 'Bank call', preface: 'I need to call the bank.' },
    settings,
    now,
  });
}

export function buildSampleReport() {
  return {
    date: '2026-12-27',
    items: [
      {
        at: '2026-12-27T08:15:00.000Z',
        label: 'egg',
        foodToken: 'egg',
        quantityScaled: 2000,
        quantity: 2,
        unit: 'piece',
        kcalScaled: 144000,
        kcal: 144,
        source: 'local',
      },
      {
        at: '2026-12-27T08:15:00.000Z',
        label: 'milk',
        foodToken: 'milk',
        quantityScaled: 1000,
        quantity: 1,
        unit: 'cup',
        kcalScaled: 153600,
        kcal: 153.6,
        source: 'cache',
      },
    ],
    unknown: [{ label: 'dragon fruit', reason: 'unknown-food' }],
    totals: { kcalScaled: 297600, kcal: 297.6, itemCount: 2, unknownCount: 1 },
  };
}
