# Decision 0005: The Interface and the Preview Loop

- Status: accepted
- Date: 2026-12-27

## Context

Both chains run from the command line, and no screen exists yet. A person who
wants to see what a saved note looks like has nowhere to look, and a contributor
who changes a text rule cannot check the reading experience before a native
shell exists. The recording screen arrives later, and a check that needs a
device build for every change to a sentence would slow the work down. This
record states the rules that the interface follows and the loop that shows it on
the local machine before any device build.

## The rules the interface follows

1. The page opens on the capture view. One press starts the recorder and the
   next press stops it, a tabular timer counts the seconds, and no field asks
   for a title, a folder, or a tag before the note is saved.
2. A saved entry leads with the extractive topic line, the short preface, and
   the cleaned transcript in a reading measure of about sixty-eight characters.
   The audio player, the original transcript, the segments, the flagged lines,
   and the audio facts wait inside a closed section named Source and edits.
3. A check-in stays optional. The timeline holds one row per day with the notes
   of that day and one check-in. The note is typed by hand and a tag is set by a
   press. No streak, no score, and no automatic nudge appears anywhere.
4. Titles and prefaces are set in a serif face and the body in a sans face.
   Tabular numerals are held for times, counts, and totals. A pale hairline
   carries structure, and a crisp keyline marks only a control that takes a
   press.
5. Every entry carries a download action for the markdown file and for the json
   file. A sentence that a rule flagged carries a quiet rule and the word
   Flagged, so a note written by a rule never blends into the words a person
   spoke.
6. A saved entry names the engine that read its words in one quiet line under
   the stamp. The line reads Local speech engine for a local run, and it reads
   Sample transcript for the scripted fallback, so a sample never passes for
   real speech recognition. The capture status names the same engine after a
   note lands.
7. Before a note starts, the capture status says in one plain sentence which
   engine will answer and why. It reads Local speech engine ready when the
   model file is in the models folder and the runtime is found, Sample
   transcript in use when the model file is missing, and Local speech engine
   cannot start when the model file is present but the runtime is missing. The
   page reads the presence on each load, so placing or removing the model file
   changes the sentence after a reload.

## The preview loop

The preview holds three pieces. The page sits in `src/ui/` as the markup, the
style sheet, and one script. The view models in the same folder turn a stored
record into the shape that the page draws, so the page holds no rule of its own
and a unit test reads the same value the page reads. The capture view in the
same folder holds the sentences about a recording and the turn from recorded
sound to a wave file, so the page and the server ask it for both. The server in
`src/ui/ui-server.js`, started by `scripts/serve-ui.js`, serves the page, the
modules the page imports, the records in the local data root, the check-in
file, the capture route, and the two download routes.

The page and the server exchange one payload. A capture, a saved check-in, and a
page load all answer with the entries, the day rows, and the event tags, so the
page redraws from one value and never patches a row by hand. The payload also
carries the local engine name, whether the model file is present, and whether
the speech runtime is present, so the capture status can name the engine that
will answer before a note starts.

## The capture boundary before the engine

The page records the sound of a note through the browser microphone, turns the
recording into a wave file, and posts the bytes to the capture route. The
capture step in `src/ui/mock-core.js` writes the clip into the recordings folder
of the data root under a name of its own, then hands the clip to the same
ingest step and the same pipeline that the demo script uses, and returns the
record that the chain exports. The registry in
`src/audio/transcription-adapter.js` holds the local speech engine and the
scripted engine. The local engine answers while its model file sits in the
ignored `models` folder, and the scripted engine answers otherwise, so a fresh
clone, an offline run, and a browser check all finish a note. A browser with no
recorder answers in one plain sentence and disables the record trigger, so the
page never shows a control that cannot work.

Decision 0006 moves the page flow to a browser vault and a speech worker that
takes each note in windows. The capture route stays for a direct post, and its
words come from the local speech engine while its model file sits in the
ignored `models` folder. The worker follows the same rule for every window of a
note and keeps the scripted engine as its fallback.

A capture takes the first free name in the recordings folder. A note that lands
in the same millisecond as its neighbour moves one millisecond on for each
attempt, so two notes keep two clips, two clip ids, and two record ids. A step
that stops after the write names the kept file on its failure, so the server
can say where the recording stays in one plain sentence.

## The local speech check

`npm run verify:speech` runs `scripts/verify-local-speech.js` and checks the
local speech setup before a person records a note. The check reports the
runtime command, the resolved runtime path, the version line when the runtime
prints one, the model file path, and the shape of the word list that one short
probe clip returns through `parseRuntimeJson`. The report reads the same engine
presence and readiness sentence that the worker health path and the capture
band read, so the page and the terminal check agree before the first press.
The check asks the runtime for the full word list with `--output-json-full` and
keeps the terminal quiet with `--no-prints`. It prints one JSON block and exits
with a failing code when the runtime, the model file, the word list, or the
time limit stops it. The probe and the word list live under the ignored data
root and leave no file behind.

## The browser checks

`playwright.config.js` starts one stack per viewport, the page server and the
speech worker together, and drives the page in three viewports: a desktop
browser, a mobile Chrome profile, and a mobile Safari profile. Each viewport
holds its own ports and its own data root inside the ignored folder
`var/ui-artifacts`, so the three run at the same time
and a run never touches the notes that the preview itself reads. The three
folder names under that artifact folder and the wait for a ready server sit in
the `ui` block of `src/settings/config.js`, so the browser config reads them
rather than spelling a name of its own. Each viewport reads its model weights
from an empty folder under its own data root, so a check records through the
scripted engine even on a machine that holds a speech model. A failed check
keeps a trace and a screenshot under the same folder, and the report opens from
one command.

The node suite stays the one command that runs without a network. The browser
checks run under their own command, and the browser binaries are installed once
before the first run. The two chromium viewports take a fake capture device, so
a check records a note and stops it on a machine with no microphone. The mobile
Safari viewport holds no recorder, and its check reads the one plain sentence
that the page shows there. The checks cover the capture view, the recorded
note, the readable parts of a saved entry, the closed source section, the
download action, the empty check-in, the engine readout for a local note and a
sample note, the readiness line before a note starts for the sample, ready,
and unavailable states, the reading contrast in light and dark, and the width
of the page in all three viewports.

## Consequences

- The interface exists as a preview before any native shell, and the shell can
  wrap the same page later.
- The installed packages, the browser binaries, and the check artifacts stay
  out of the tracked tree. The lock file is tracked, so an install repeats.
- The three browser viewports run side by side because each holds its own data
  root and server, so a browser run takes about as long as the slowest viewport.
- The icon has one source image in `assets/aumemo-icon.svg`, and the favicon is
  generated from it into the ignored data root.
- A capture and a worker note read their words through the local speech engine
  while its model file sits in the ignored `models` folder, and through the
  scripted engine otherwise. The browser checks read an empty model folder under
  their own data roots, so they keep a fixed sample transcript and depend on no
  wording beyond that sample. Each saved entry names the engine that answered,
  and the sample label states that the words are a sample rather than speech.
- A capture that stops before the note is finished keeps the recording in the
  recordings folder and adds no entry, and the page says why in one sentence.
- The capture band states which engine will answer before a note starts, so a
  sample transcript is clear before the first press.
- The local speech check reports the same readiness at the terminal that the
  capture band shows before a note starts.
- A reader needs the browser binaries once before the browser checks can run.
  The node suite does not need them.
