import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  defaultSettings,
  getFormatSpec,
  listSupportedFormats,
  loadSettings,
  mergeSettings,
  resolveDataPath,
  resolveExportFolder,
  resolveModelPath,
} from '../../src/settings/config.js';
import { isFeatureEnabled, listFlags, requireFeature } from '../../src/settings/feature-flags.js';
import playwrightConfig from '../../playwright.config.js';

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
  assert.equal(defaultSettings.modelRoot, 'models');
  assert.equal(defaultSettings.transcription.local.name, 'local-speech');
  assert.deepEqual(defaultSettings.transcription.local.versionArguments, ['--version']);
  assert.equal(defaultSettings.transcription.local.modelFileName, 'ggml-base.en.bin');
  assert.equal(defaultSettings.transcription.fallback.name, 'scripted-preview');
  assert.equal(defaultSettings.recordings.maxNameAttempts, 100);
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
  assert.equal(resolveModelPath(defaultSettings, 'ggml-base.en.bin'), path.resolve('models', 'ggml-base.en.bin'));
});

test('the browser checks take their folders and ready timeout from the settings', () => {
  const { ui } = defaultSettings;
  const artifacts = path.join(defaultSettings.dataRoot, ui.artifactFolder);
  assert.equal(playwrightConfig.outputDir, path.join(artifacts, ui.checkRunFolder));
  const report = playwrightConfig.reporter.find((entry) => entry[0] === 'html');
  assert.equal(report[1].outputFolder, path.join(artifacts, ui.checkReportFolder));
  const waitTimes = playwrightConfig.webServer.map((server) => server.timeout);
  assert.deepEqual(waitTimes, playwrightConfig.webServer.map(() => ui.checkServerReadyTimeoutMs));
  for (const server of playwrightConfig.webServer) {
    assert.ok(server.command.includes(path.join(artifacts, ui.checkDataFolder)));
  }
  const source = readFileSync(new URL('../../playwright.config.js', import.meta.url), 'utf8');
  for (const value of [ui.checkDataFolder, ui.checkReportFolder, ui.checkRunFolder, ui.checkServerReadyTimeoutMs]) {
    assert.equal(source.includes(`'${value}'`), false, `the browser config spells ${value} on its own`);
  }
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
