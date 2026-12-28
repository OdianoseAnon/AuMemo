import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { defaultSettings, resolveDataPath } from '../settings/config.js';

// One source image holds the mark of the application, and every icon the
// application ships is generated from it. The source stays the only copy in
// the tree; the generated files land in the ignored data root.

export function iconOutputPath(settings = defaultSettings) {
  return resolveDataPath(settings, settings.ui.artifactFolder, 'icon', settings.ui.iconFileName);
}

export function applyPixelSize(markup, pixelSize) {
  return String(markup).replace(/<svg\b/, `<svg width="${pixelSize}" height="${pixelSize}"`);
}

export async function buildFavicon({ settings = defaultSettings } = {}) {
  const source = await readFile(settings.ui.iconSource, 'utf8');
  const target = iconOutputPath(settings);
  const markup = applyPixelSize(source, settings.ui.iconPixelSize);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, markup, 'utf8');
  return Object.freeze({ sourcePath: settings.ui.iconSource, targetPath: target, markup });
}
