import test from 'node:test';
import assert from 'node:assert/strict';
import { buildClipRow, buildClipRows, buildFolderRows, clipTimeLabel } from '../../src/ui/vault-view.js';

// The vault view turns one stored clip into the row that the page draws. A clip
// that waits offers a retry and a delete control, a clip that became a record
// offers the delete control alone, and a folder clip that the browser cannot
// send again reads as one plain sentence.

const waitingClip = Object.freeze({
  digest: 'a'.repeat(64),
  recordedAt: '2026-12-27T09:15:00.000Z',
  byteLength: 32044,
  status: 'pending',
  recordId: null,
  keptFileName: null,
  reason: 'worker.unreachable',
  attempts: 2,
  updatedAt: '2026-12-27T09:15:05.000Z',
});

const doneClip = Object.freeze({
  ...waitingClip,
  digest: 'b'.repeat(64),
  status: 'done',
  recordId: 'record-2026-12-27T09-15-00-000Z',
  keptFileName: 'note-2026-12-27T09-15-00-000Z.wav',
  reason: null,
});

test('a clip that waits says why and offers a retry and a delete control', () => {
  const row = buildClipRow(waitingClip);
  assert.equal(row.timeLabel, '2026-12-27 09:15:00');
  assert.equal(row.statusLabel, 'Waiting for the speech worker');
  assert.match(row.detail, /speech worker did not answer/);
  assert.deepEqual(row.actions.map((action) => action.id), ['retry', 'delete']);
  assert.deepEqual(row.actions.map((action) => action.label), ['Try this note again', 'Delete this note']);
  assert.equal(/[()[\]]/.test(row.detail), false);
});

test('a clip that became a record offers the delete control alone and names the record', () => {
  const row = buildClipRow(doneClip);
  assert.equal(row.statusLabel, 'Saved as a record');
  assert.match(row.detail, /Record record-2026-12-27T09-15-00-000Z holds the words of this note/);
  assert.deepEqual(row.actions.map((action) => action.id), ['delete']);
  assert.equal(row.actions[0].label, 'Delete the browser copy');
});

test('a short time label reads as the stored string itself', () => {
  assert.equal(clipTimeLabel('2026-12-27'), '2026-12-27');
  assert.equal(clipTimeLabel(undefined), '');
  assert.equal(buildClipRows([waitingClip, doneClip]).length, 2);
});

test('a folder clip counts as waiting only when the vault holds no copy of it', () => {
  const folderClips = [
    { fileName: 'note-2026-12-27T09-15-00-000Z.wav', byteLength: 32044 },
    { fileName: 'note-2026-12-27T10-00-00-000Z.wav', byteLength: 1000 },
  ];
  const rows = buildFolderRows(folderClips, [waitingClip, doneClip]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].fileName, 'note-2026-12-27T10-00-00-000Z.wav');
  assert.match(rows[0].detail, /This browser holds no copy to send again/);
  assert.equal(buildFolderRows(folderClips, []).length, 2);
});
