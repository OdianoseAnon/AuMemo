import path from 'node:path';
import { renderStableJson } from '../shared/json-utils.js';
import { defaultSettings, resolveExportFolder } from '../settings/config.js';
import { fileSystemWriter } from '../records/export-writer.js';
import { formatScaled } from './exact-arithmetic.js';

export function renderFoodLogMarkdown(report) {
  const lines = [];
  lines.push(`# Food log for ${report.date}`, '');
  lines.push('## Items', '');
  if (report.items.length === 0) {
    lines.push('No items were logged.');
  }
  for (const item of report.items) {
    lines.push(`- ${item.label}: ${formatScaled(item.quantityScaled)} ${item.unit} holds ${formatScaled(item.kcalScaled)} kilocalories, matched from ${item.source}.`);
  }
  lines.push('', '## Unresolved items', '');
  if (report.unknown.length === 0) {
    lines.push('No items were left unresolved.');
  }
  for (const entry of report.unknown) {
    lines.push(`- ${entry.label}: ${entry.reason}`);
  }
  lines.push('', '## Daily total', '');
  lines.push(`- Kilocalories: ${formatScaled(report.totals.kcalScaled)}`);
  lines.push(`- Items: ${report.totals.itemCount}`);
  lines.push(`- Unresolved: ${report.totals.unknownCount}`);
  lines.push('', `Report date: ${report.date}`, '');
  lines.push('Every total is held as a whole number of thousandths of a kilocalorie.');
  return `${lines.join('\n')}\n`;
}

export function renderFoodLogJson(report) {
  return renderStableJson(report);
}

export function buildFoodLogFilePaths(report, settings = defaultSettings) {
  const folder = resolveExportFolder(settings, 'food-logs');
  const base = `${settings.export.foodLogFilePrefix}-${report.date}`;
  return {
    folder,
    markdownPath: path.join(folder, `${base}${settings.export.markdownExtension}`),
    jsonPath: path.join(folder, `${base}${settings.export.jsonExtension}`),
  };
}

export async function writeFoodLogExport(report, { settings = defaultSettings, writer = fileSystemWriter } = {}) {
  const paths = buildFoodLogFilePaths(report, settings);
  const markdown = renderFoodLogMarkdown(report);
  const json = renderFoodLogJson(report);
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
