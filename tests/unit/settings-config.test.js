import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  defaultSettings,
  getFormatSpec,
  listSupportedFormats,
  loadSettings,
  mergeSettings,
  resolveDataPath,
  resolveExportFolder,
} from '../../src/settings/config.js';
import { isFeatureEnabled, listFlags, requireFeature } from '../../src/settings/feature-flags.js';

test('the default settings are frozen and hold every section', () => {
  assert.equal(Object.isFrozen(defaultSettings), true);
  assert.equal(Object.isFrozen(defaultSettings.audio), true);
  assert.equal(Object.isFrozen(defaultSettings.fillers.words), true);
  assert.deepEqual(listSupportedFormats(defaultSettings), ['wav', 'mp3', 'm4a', 'ogg', 'flac']);
  assert.equal(defaultSettings.transcription.segmentThreshold, 0.4);
  assert.equal(defaultSettings.transcription.wordThreshold, 0.55);
  assert.ok(defaultSettings.fillers.words.includes('um'));
  assert.ok(defaultSettings.fillers.phrases.includes('you know'));
  assert.equal(defaultSettings.export.recordsFolder, 'records');
  assert.equal(defaultSettings.export.foodLogFolder, 'food-logs');
});

test('an override merges into the defaults without touching them', () => {
  const settings = loadSettings({ flags: { calorieEpic: true }, transcription: { wordThreshold: 0.8 } });
  assert.equal(settings.flags.calorieEpic, true);
  assert.equal(settings.transcription.wordThreshold, 0.8);
  assert.equal(settings.transcription.segmentThreshold, 0.4);
  assert.equal(defaultSettings.flags.calorieEpic, false);
  assert.equal(defaultSettings.transcription.wordThreshold, 0.55);
  assert.equal(Object.isFrozen(settings), true);
  assert.equal(Object.isFrozen(settings.transcription), true);
});

test('a settings override must be a plain object', () => {
  assert.throws(() => mergeSettings(defaultSettings, [1, 2]), { code: 'settings.override-invalid' });
});

test('format specs and export folders come from the same place', () => {
  assert.equal(getFormatSpec(defaultSettings, 'wav').mimeType, 'audio/wav');
  assert.throws(() => getFormatSpec(defaultSettings, 'aiff'), { code: 'audio.unsupported-format' });
  assert.equal(resolveExportFolder(defaultSettings, 'records'), path.resolve('var', 'records'));
  assert.equal(resolveExportFolder(defaultSettings, 'food-logs'), path.resolve('var', 'food-logs'));
  assert.throws(() => resolveExportFolder(defaultSettings, 'photos'), { code: 'settings.unknown-export-kind' });
  assert.equal(resolveDataPath(defaultSettings, 'recordings', 'note.wav'), path.resolve('var', 'recordings', 'note.wav'));
});

test('the calorie epic flag stays off until a run turns it on', () => {
  assert.ok(listFlags(defaultSettings).includes('calorieEpic'));
  assert.equal(isFeatureEnabled(defaultSettings, 'calorieEpic'), false);
  assert.throws(() => requireFeature(defaultSettings, 'calorieEpic'), { code: 'flags.disabled' });
  const enabled = loadSettings({ flags: { calorieEpic: true } });
  assert.equal(isFeatureEnabled(enabled, 'calorieEpic'), true);
  assert.equal(requireFeature(enabled, 'calorieEpic'), true);
  assert.throws(() => isFeatureEnabled(defaultSettings, 'photoScan'), { code: 'flags.unknown-flag' });
});
