import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { defaultSettings, loadSettings } from '../../src/settings/config.js';
import { applyPixelSize, buildFavicon, iconOutputPath } from '../../src/ui/icon-build.js';

test('the favicon is generated from the one source image and lands in the data root', async () => {
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'aumemo-icon-'));
  try {
    const settings = loadSettings({ dataRoot });
    const result = await buildFavicon({ settings });
    assert.equal(result.sourcePath, defaultSettings.ui.iconSource);
    assert.equal(result.targetPath, iconOutputPath(settings));
    assert.ok(result.targetPath.startsWith(path.resolve(dataRoot)));
    const written = await readFile(result.targetPath, 'utf8');
    assert.equal(written, result.markup);
    assert.match(written, new RegExp(`<svg width="${defaultSettings.ui.iconPixelSize}" height="${defaultSettings.ui.iconPixelSize}"`));
    assert.match(written, /viewBox="0 0 32 32"/);
  } finally {
    await rm(dataRoot, { recursive: true, force: true });
  }
});

test('a pixel size applies once, so a generated icon is never sized twice', () => {
  const source = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"></svg>';
  const sized = applyPixelSize(source, 32);
  assert.equal(sized, '<svg width="32" height="32" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"></svg>');
  assert.equal(applyPixelSize(source, 48).includes('width="48"'), true);
});
