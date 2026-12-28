# AuMemo

AuMemo turns a spoken note into a written record that is easy to read later.
Recordings stay on the local machine from capture to export. The repository sits
at its first commit, so this page states the goal and the ground rules instead of
finished features.

## What the project does

The issue list holds the detail. The short version follows.

1. A voice memo is captured and transcribed on the local machine, and spoken
   fillers are removed from the text.
2. The transcript is analyzed for parts of speech and sentence structure, and a
   topic title and a short preface are taken from the words already in the entry.
3. An entry can be downloaded as a readable document, and a habit check-in can be
   marked by hand on a timeline.
4. A later stage reads a meal from speech, looks calories up in a fixed table, and
   reports the intake for a day.

## Ground rules

- Audio, transcripts, and records stay on the local machine.
- Settings live in one module, and every other file reads them from there.
- A name describes one thing in plain words.
- The test harness runs with one command and needs no network access.

## Where to look

- `docs/decisions/0001-repo-and-sanitization.md` records the layout, the writing
  rules, and the branch workflow.
- The issue list carries every requirement, including one backlog item that waits
  for the others.

## Status

Nothing has been built yet. The first commit holds this page, the ignore rules,
and the first decision record.
