import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { defaultSettings, resolveExportFolder } from '../settings/config.js';
import { formatStamp } from '../shared/time.js';
import { renderRecordMarkdown } from './record-markdown.js';
import { renderRecordJson } from './record-json.js';

export function buildExportFileName(prefix, stamp, extension) {
  return `${prefix}-${stamp}${extension}`;
}

export function buildRecordFilePaths(record, settings = defaultSettings) {
  const folder = resolveExportFolder(settings, 'records');
  const stamp = formatStamp(record.createdAt);
  return {
    folder,
    markdownPath: path.join(folder, buildExportFileName(settings.export.recordFilePrefix, stamp, settings.export.markdownExtension)),
    jsonPath: path.join(folder, buildExportFileName(settings.export.recordFilePrefix, stamp, settings.export.jsonExtension)),
  };
}

export const fileSystemWriter = Object.freeze({
  async ensureFolder(folder) {
    await mkdir(folder, { recursive: true });
  },
  async writeTextFile(filePath, text) {
    await writeFile(filePath, text, 'utf8');
  },
});

export async function writeRecordExport(record, { settings = defaultSettings, writer = fileSystemWriter } = {}) {
  const paths = buildRecordFilePaths(record, settings);
  const markdown = renderRecordMarkdown(record);
  const json = renderRecordJson(record);
  await writer.ensureFolder(paths.folder);
  await writer.writeTextFile(paths.markdownPath, markdown);
  await writer.writeTextFile(paths.jsonPath, json);
  return {
    folder: paths.folder,
    markdownPath: paths.markdownPath,
    jsonPath: paths.jsonPath,
    markdown,
    json,
    bytes: { markdown: Buffer.byteLength(markdown), json: Buffer.byteLength(json) },
  };
}
