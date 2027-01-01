# AuMemo

AuMemo turns a spoken note into a written record that is easy to read later.
Recordings stay on the local machine from capture to export. This page states
the goal, the ground rules, and where the detail lives.

## What the project does

The issue list holds the detail. The short version follows.

1. A voice memo is captured and transcribed on the local machine, and spoken
   fillers are removed from the text.
2. The transcript is analyzed for parts of speech and sentence structure, and
   a topic title and a short preface are taken from the words in the entry.
3. An entry can be downloaded as a readable document, and a habit check-in
   can be marked by hand on a timeline.
4. A later stage reads a meal from speech, looks calories up in a fixed table,
   and reports the intake for a day.

## Ground rules

- Audio, transcripts, and records stay on the local machine.
- Settings live in one module, and every other file reads them from there.
- A name describes one thing in plain words.
- The test harness runs with one command and needs no network access.

## Where to look

- `docs/decisions/0001-repo-and-sanitization.md` records the layout, the writing
  rules, and the branch workflow.
- `docs/decisions/0002-offload-architecture.md` records the note chain, from the
  audio file to the record export.
- `docs/decisions/0003-calorie-epic-and-testing.md` records the food log chain
  and the test layers.
- `docs/decisions/0004-build-architecture.md` records the layer split, the rules
  for the bridge between a shell and the engine, and where the engine lives.
- `docs/decisions/0005-interface-and-preview.md` records the rules the interface
  follows and the preview loop that shows it on the local machine.
- `docs/decisions/0006-vault-and-ephemeral-worker.md` records the browser vault,
  the window plan, and the short lived speech worker.
- `docs/manual-verification.md` holds the steps that check both chains against
  real files, and the steps that open the preview page and its browser checks.
- The issue list carries every requirement, including one backlog item that
  waits for the others.

## Running the project

    npm test
    npm run preview
    npm run verify:speech
    npm run test:ui
    npm run demo:offload -- var/sample-note.wav
    npm run demo:food-log

The preview script serves the page on `http://127.0.0.1:4173` and starts the
speech worker beside it on `http://127.0.0.1:4175`, and the browser checks drive
that page in a desktop and two mobile viewports, each on its own ports and its
own data root so the three run at the same time. The browser binaries are
installed once with `npx playwright install chromium webkit`. The two demo
scripts write their files under `var`, which git ignores. The food log demo
turns the flag on for its own run. The default in `src/settings/config.js` keeps
the flag off.

## Status

The note chain runs end to end, from an audio file through the transcript, the
text cleanup, the grammar notes, the title, and the two exported files. The food
log chain runs end to end behind a flag. The preview page records a note through
the browser microphone, keeps the sound in the browser vault until it is
deleted, sends the note in windows to the speech worker, and shows the entries
and the timeline from the same records. The capture route and the speech worker
hand their words to the local speech engine while its model file sits in the
ignored `models` folder, and to the scripted engine otherwise, so a fresh clone
still finishes a note. Each entry names the engine that read its words, and a
sample transcript says so plainly. Before a note starts, the capture band names
the engine that will answer and why, and `npm run verify:speech` checks the
runtime, the model file, and the word list shape from the terminal, so the
sample is clear before the first press. The browser checks cover it in three
viewports. The test harness holds 233 tests over thirty-seven files and needs
no network. The native shell comes next.
