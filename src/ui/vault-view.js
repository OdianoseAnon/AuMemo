import { keptClipSentence, unfinishedReason } from './capture-view.js';

// The vault view turns one stored clip into the row that the page draws beside
// the entries. A clip that the speech worker has not answered for offers a retry
// and a delete control, and a clip that became a record offers the delete
// control alone, because the raw sound stays in the browser until a person asks
// for it to go. Every function reads plain values and returns plain values.

export function clipTimeLabel(recordedAt) {
  const text = String(recordedAt ?? '');
  if (text.length < 19) return text;
  return `${text.slice(0, 10)} ${text.slice(11, 19)}`;
}

export function buildClipRow(clip) {
  const waiting = clip.status !== 'done';
  const detail = waiting
    ? `${unfinishedReason(clip.reason)}. The browser keeps the sound of this note.`
    : `Record ${clip.recordId} holds the words of this note.`;
  const actions = waiting
    ? [
      Object.freeze({ id: 'retry', label: 'Try this note again' }),
      Object.freeze({ id: 'delete', label: 'Delete this note' }),
    ]
    : [Object.freeze({ id: 'delete', label: 'Delete the browser copy' })];
  return Object.freeze({
    digest: clip.digest,
    timeLabel: clipTimeLabel(clip.recordedAt),
    statusLabel: waiting ? 'Waiting for the speech worker' : 'Saved as a record',
    detail,
    actions: Object.freeze(actions),
  });
}

export function buildClipRows(clips) {
  return (clips ?? []).map(buildClipRow);
}

// A recording in the folder whose clip sits in the vault is already offered by
// that row, so the folder list holds only the clips that the browser cannot
// send again.
export function buildFolderRows(folderClips, clips) {
  const held = new Set((clips ?? []).map((clip) => clip.keptFileName).filter(Boolean));
  return (folderClips ?? [])
    .filter((clip) => !held.has(clip.fileName))
    .map((clip) => Object.freeze({ fileName: clip.fileName, detail: keptClipSentence(clip.fileName) }));
}
