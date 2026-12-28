import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildRecordFilePaths, writeRecordExport } from '../../src/records/export-writer.js';
import { renderRecordJson } from '../../src/records/record-json.js';
import { renderRecordMarkdown } from '../../src/records/record-markdown.js';
import { loadSettings } from '../../src/settings/config.js';
import { buildSampleRecord } from '../fixtures/sample-record.js';

test('the markdown record holds the summary, prompt, and timeline sections', () => {
  const markdown = renderRecordMarkdown(buildSampleRecord());
  assert.ok(markdown.startsWith('# Bank call\n'));
  assert.ok(markdown.includes('## Transcript'));
  assert.ok(markdown.includes('I need to call the bank.'));
  assert.ok(markdown.includes('## Grammar notes'));
  assert.ok(markdown.includes('## Habit prompts'));
  assert.ok(markdown.includes('Did you follow up on Bank call?'));
  assert.ok(markdown.includes('## Timeline'));
  assert.ok(markdown.includes('record.transcribed'));
  assert.ok(markdown.includes('- Duration: 1500 milliseconds'));
  assert.ok(markdown.includes('- Channels: 1 channel'));
  assert.ok(markdown.endsWith('\n'));
});

test('the json record is stable and sorts its keys', () => {
  const record = buildSampleRecord();
  const json = renderRecordJson(record);
  const parsed = JSON.parse(json);
  assert.equal(parsed.id, record.id);
  const keys = Object.keys(parsed);
  assert.deepEqual(keys, [...keys].sort());
  assert.equal(renderRecordJson(record), json);
  assert.ok(json.endsWith('\n'));
});

test('record file paths use the configured export folder and record stamp', () => {
  const settings = loadSettings({ dataRoot: 'var' });
  const paths = buildRecordFilePaths(buildSampleRecord(), settings);
  assert.equal(paths.folder, path.resolve('var', 'records'));
  assert.equal(paths.markdownPath, path.join(path.resolve('var', 'records'), 'record-2026-12-27T09-15-00-000Z.md'));
  assert.equal(paths.jsonPath, path.join(path.resolve('var', 'records'), 'record-2026-12-27T09-15-00-000Z.json'));
});

test('writeRecordExport hands both files to the supplied writer', async () => {
  const writes = [];
  const writer = {
    async ensureFolder(folder) {
      writes.push({ kind: 'folder', folder });
    },
    async writeTextFile(filePath, text) {
      writes.push({ kind: 'file', filePath, length: text.length });
    },
  };
  const exported = await writeRecordExport(buildSampleRecord(), { writer });
  assert.equal(writes.length, 3);
  assert.equal(writes[0].kind, 'folder');
  assert.equal(writes[1].filePath, exported.markdownPath);
  assert.equal(writes[2].filePath, exported.jsonPath);
  assert.ok(exported.bytes.markdown > 0);
  assert.ok(exported.bytes.json > 0);
});

test('writeRecordExport writes real files under the data root', async () => {
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'aumemo-records-'));
  const settings = loadSettings({ dataRoot });
  const exported = await writeRecordExport(buildSampleRecord(), { settings });
  const markdown = await readFile(exported.markdownPath, 'utf8');
  assert.ok(markdown.includes('# Bank call'));
  const parsed = JSON.parse(await readFile(exported.jsonPath, 'utf8'));
  assert.equal(parsed.title, 'Bank call');
  assert.equal(parsed.events.length, 2);
});
