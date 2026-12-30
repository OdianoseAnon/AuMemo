import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { defaultSettings, resolveDataPath, resolveExportFolder } from '../settings/config.js';
import { renderStableJson } from '../shared/json-utils.js';

// The store reads the record files and the check-in file from the local data
// root and writes the check-in file back. A missing folder reads as an empty
// list, so a fresh clone opens on an empty page instead of an error.

export async function readRecords(settings = defaultSettings) {
  const folder = resolveExportFolder(settings, 'records');
  let names = [];
  try {
    names = await readdir(folder);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const records = [];
  for (const name of names.filter((entry) => entry.endsWith(settings.export.jsonExtension))) {
    try {
      records.push(JSON.parse(await readFile(path.join(folder, name), 'utf8')));
    } catch {
      // A half written file is skipped, because one unreadable record must not
      // hide the rest of the day.
    }
  }
  return records.sort((left, right) => String(right.createdAt ?? '').localeCompare(String(left.createdAt ?? ''))
    || String(right.id ?? '').localeCompare(String(left.id ?? '')));
}

export function checkInFilePath(settings = defaultSettings) {
  return resolveDataPath(settings, settings.ui.timelineFolder, settings.ui.timelineFileName);
}

export async function readCheckIns(settings = defaultSettings) {
  try {
    const parsed = JSON.parse(await readFile(checkInFilePath(settings), 'utf8'));
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export async function writeCheckIns(checkIns, settings = defaultSettings) {
  await mkdir(path.dirname(checkInFilePath(settings)), { recursive: true });
  await writeFile(checkInFilePath(settings), renderStableJson(checkIns), 'utf8');
  return checkIns;
}

export function findRecord(records, recordId) {
  return (records ?? []).find((record) => record?.id === recordId) ?? null;
}

export function recordFilePath(recordId, kind, settings = defaultSettings) {
  if (!/^[A-Za-z0-9-]+$/.test(String(recordId ?? ''))) return null;
  const extensions = { markdown: settings.export.markdownExtension, json: settings.export.jsonExtension };
  const extension = extensions[kind];
  if (!extension) return null;
  return path.join(resolveExportFolder(settings, 'records'), `${recordId}${extension}`);
}

// A recording that no record names is a kept clip, and the page lists it so a
// person sees the sound that a stopped step left in the recordings folder.
export async function readKeptClips(settings = defaultSettings, records = null) {
  const folder = resolveDataPath(settings, settings.recordings.folder);
  let names = [];
  try {
    names = await readdir(folder);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const known = records ?? await readRecords(settings);
  const named = new Set(known.map((record) => path.basename(String(record?.audio?.filePath ?? ''))).filter(Boolean));
  const extension = settings.audio.formats.wav.extension;
  const clips = [];
  for (const name of names.filter((entry) => entry.endsWith(extension) && !named.has(entry)).sort()) {
    const info = await stat(path.join(folder, name)).catch(() => null);
    if (info) clips.push(Object.freeze({ fileName: name, byteLength: info.size }));
  }
  return clips;
}

export function audioFilePath(record, settings = defaultSettings) {
  const filePath = record?.audio?.filePath;
  if (!filePath) return null;
  const resolved = path.resolve(filePath);
  const root = resolveDataPath(settings);
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) return null;
  return resolved;
}
