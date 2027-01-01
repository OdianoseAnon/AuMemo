# Manual Verification Steps

- Date: 2027-01-01

The steps below check the two chains against real files. A reader runs them
after a change that touches the audio path, the text path, the arithmetic, or
the export.

## What the repository holds now

The repository holds the modules under `src/` and the demo scripts under
`scripts/`. There is no native recording screen yet, so the first step captures
audio with any recorder the device or the emulator already provides and copies
the file onto the computer. The preview page in part four records a note through
the browser microphone, keeps the sound in the browser vault, and sends the note
in windows to the speech worker on the loopback address. The capture route and
the speech worker take their words from the local speech engine while its model
file sits in the ignored `models` folder, and from the scripted engine
otherwise. The demo script replays a stored transcript for the words, so the
words in the record come from the demo script and the format, the duration, the
sample rate, and the channel count come from the audio file itself. A real
speech engine takes the place of the replay engine through the same three
members.

## Part one: a spoken note

### Step 1. Capture the audio file

1. Open the recorder on the device or the emulator.
2. Record five to fifteen seconds of clear speech that holds one spoken filler
   such as `um` and one task.
3. Stop the recording and share or save the file.
4. Copy the file into the project folder as `var/sample-note.wav`. The `var`
   folder is ignored by git, so the file never enters the change.

A WAV file gives the duration, the sample rate, and the channel count. The other
allowed formats, `mp3`, `m4a`, `ogg`, and `flac`, are accepted by the ingest
step without a header read, so those facts print as `unknown`.

### Step 2. Run the demo

    node scripts/demo-offload.js var/sample-note.wav

or with npm:

    npm run demo:offload -- var/sample-note.wav

The script prints one JSON block with `recordId`, `title`, `wordCount`,
`findingCodes`, `markdownPath`, and `jsonPath`. A sample run reads:

    {
      "recordId": "record-2026-12-28T01-40-44-173Z",
      "title": "Bank call mortgage need",
      "wordCount": 19,
      "findingCodes": [],
      "markdownPath": "...\\var\\records\\record-2026-12-28T01-40-44-173Z.md",
      "jsonPath": "...\\var\\records\\record-2026-12-28T01-40-44-173Z.json"
    }

A second argument sets the data root, for example
`node scripts/demo-offload.js var/sample-note.wav var`.

### Step 3. Read the two files

Open both paths printed by the script and confirm each line below.

- The heading matches the printed title and holds no filler word.
- The paragraph under the heading is the preface, and it holds whole sentences
  taken from the note.
- `## Transcript` holds the cleaned text, so `Um` and `Basically` are gone and
  the capital letter after the full stop is back. The printed `wordCount`
  matches the words on that line, which reads 19 for the demo script.
- `## Grammar notes` lists one bullet per finding, or the line that says no
  notes were raised.
- `## Habit prompts` lists the daily prompt and the weekly prompt, both naming
  the title.
- `## Timeline` lists `record.created` and `record.transcribed`, and the
  transcribed line sits second.
- `## Recording` shows the duration in milliseconds, the sample rate in hertz,
  and `1 channel` for a mono file.
- `Record id` matches the printed id, and the export format version reads `1`.
- The JSON file holds the same title, transcript, and ids, with keys in sorted
  order.
- The `lowConfidence` list is empty when every word clears the threshold, and
  the JSON notes `reviewSuggested: false` with it.

### Step 4. Check the format gate

Copy the same audio file to `var/sample-note.mp3` and run the demo against the
copy. The ingest step accepts the extension, and the replay engine refuses the
format with the message that the engine does not read `mp3`. The run stops with
the code `transcription.format-unsupported`. Delete the copy after the check.

### Step 5. Check the export folder

Open `var/records` in the file browser and confirm that the two files share the
base name from the printed id and that the id in the name matches the printed
`recordId`. Delete the pair once the check is done. The folder is ignored by
git, so the copy stays local either way.

## Part two: the food log

### Step 1. Run the demo

    npm run demo:food-log

The demo turns two spoken meal lines into one day report and writes both files.
A sample run prints five items and a total of `951.3`:

- `egg` at 144 kilocalories
- `milk` at 153.6 kilocalories
- `chicken breast` at 247.5 kilocalories
- `apple` at 95 kilocalories
- `oat` at 311.2 kilocalories

### Step 2. Read the two files

Open `var/food-logs/food-log-2026-12-28.md` and the JSON beside it, and confirm
each line below.

- Each items line names the label, the amount with two decimals, the unit, the
  kilocalories, and the rung that answered.
- `## Unresolved items` says none were left when the list is empty.
- `## Daily total` shows the kilocalories, the item count, and the unresolved
  count.
- The closing line states the thousandth rule.
- The JSON holds the scaled value beside the decimal value for every item and
  for the total.

### Step 3. Change one spoken line

Open `scripts/demo-food-log.js`, add `and half a cup of milk` to the end of the
first line, and run the demo again. Both files then show these lines:

- A second milk entry appears at 76.8 kilocalories, which is half of a cup of
  240 millilitres at 0.64 kilocalories per millilitre.
- That second milk entry reads `matched from cache`, because the first milk of
  the run stored the row and the later lookup was served from the store.
- The total rises by exactly the same 76.8, from `951.3` to `1028.1`.

Replace the added phrase with `and 1.5 cups of milk` and run the demo again.
Both files then show these lines:

- The second milk entry reads 230.4 kilocalories, and the total reads `1181.7`.

Replace the added phrase with `and one and a half cups of milk` and run the demo
again. Both files then show these lines:

- The second milk entry reads 76.8 kilocalories, the same as half a cup. The
  spoken `and` separates two items, so the phrase `one` holds no food word and
  the phrase `a half cups of milk` logs half a cup.

A mixed number such as `one and a half cups` is not read as one and a half,
because a spoken `and` separates two items in the phrase rules. A fraction is
spoken as `half a cup`, and a mixed number is spoken as a decimal such as
`1.5 cups`.

Revert the line after the check.

### Step 4. Check the two unresolved reasons

Add `and two slices of dragonfruit` to the first line and run the demo again.
Both files then show these lines:

- The item lands under `## Unresolved items` as `dragonfruit` with the reason
  `unknown-food`. The slice unit is a known unit, so the label holds the food
  word alone.
- The daily total does not move.

Then replace that phrase with `and a cup of rice` and run the demo again. Both
files then show these lines:

- The item lands under `## Unresolved items` with the reason `unit-mismatch`,
  because a cup holds volume and the rice row is held in grams.
- The daily total still does not move.

Revert the line after the check.

## Part three: the test run

1. Run `npm run test:unit`. The twenty seven files hold 171 tests and all of
   them pass in about two seconds.
2. Run `npm run test:integration`. The eight files hold 58 tests and all of
   them pass.
3. Run `npm run test:e2e`. The two files hold 4 tests and all of them pass.
4. Run `npm test`. One line reports 233 tests, 233 passing, and 0 failing.

The unit run also scans every tracked page against the writing rules in
decision 0001, so a long line, a stray bracket, a word of praise, or a named
outside tool fails the suite before a review sees it.

## Part four: the interface preview

The page runs on the local machine in a browser, so a reader sees the layout
without a device build.

1. Run `npm run preview`. The script starts the page server and the speech
   worker, waits for the worker health path and the entries route, and prints
   the page address `http://127.0.0.1:4173` and the worker address
   `http://127.0.0.1:4175`. Stop it with Control and C, and both services close.
2. Open the page address in a browser. The page holds three bands: a capture
   band with one record trigger and a tabular timer, the entries, and the
   timeline. The capture status names the speech engine that will answer before
   a note starts. In a fresh clone it reads Sample transcript in use, because
   the models folder holds no model file. A fourth band named Notes kept in
   this browser appears once the browser vault holds a clip.
3. Place the model file under `models` as `ggml-base.en.bin`, reload the page,
   and read the capture status again. With the speech runtime on the path the
   status reads Local speech engine ready. With the model file present but the
   runtime missing it reads Local speech engine cannot start. Remove the model
   file and reload the page and the status returns to Sample transcript in use.
4. Press Record a note, speak for a few seconds, and press Stop the note. A
   timer counts while the recording runs, the note lands in the browser vault
   first and then travels in windows to the speech worker, and a new entry
   appears with the topic line, the preface, the cleaned words, and the two
   download actions. The status line names the engine that read the words in
   one plain sentence, so a sample transcript never reads as real speech.
5. Look in the band named Notes kept in this browser. The row reads Saved as a
   record, names the record that holds the words, and carries one control named
   Delete the browser copy. Reload the page and the row is still there. Press
   the control and the row goes while the entry stays.
6. Press Download Markdown. The browser saves a file whose name starts with
   `record`, and the file holds the same words that the page shows.
7. Open the closed section named Source and edits. It holds the audio player,
   the original transcript, the segments, the flagged lines, the audio facts,
   and the pipeline notes. The duration in the facts is the length of the
   recording that was stopped, and the pipeline notes name the engine and the
   window count of the note. The entry also shows a quiet engine line under the
   stamp, which reads Local speech engine or Sample transcript.
8. Switch the operating system between light and dark, or press the colour
   control. The page follows the choice and the text stays readable.
9. Type a check-in note on the timeline row of the day, press one tag, and press
   Save check-in. Reload the page. The note and the tag remain, and no streak
   and no score appears anywhere.
10. Open the page in a browser that holds no recorder. The record trigger reads
    as disabled, the capture status keeps the engine sentence, and the status
    also says in one plain sentence that the browser cannot reach a microphone.

### A note that waits for the speech worker

1. Stop the preview with Control and C, then run `npm run preview:page`. The
   page server alone listens on the page address and relays to the worker port,
   where no worker is listening yet.
2. Press Record a note, speak, and press Stop the note. The page keeps the clip
   in the vault, says in one sentence that the speech worker did not answer, and
   lists the note as Waiting for the speech worker with the controls Try this
   note again and Delete this note. No entry appears.
3. Reload the page. The waiting row is still listed with the same two controls.
4. Run `npm run worker` in a second terminal. The worker prints its address and
   listens on the loopback address alone.
5. Press Try this note again in the page. The entry appears, the row reads Saved
   as a record, and the status line says that the worker let go of its copy.
   Open the folder `var/worker-jobs` and confirm that it holds no job folder.
6. Stop both terminals with Control and C.

The preview reads the same data root as the demo scripts, so an entry made here
sits beside the records that the demo wrote. The commands below set another data
root and other ports:

    node scripts/serve-stack.js var/preview 4180 4182
    node scripts/serve-ui.js var/preview 4180 4182
    node scripts/serve-worker.js var/preview 4182

The first command starts the page server and the worker together, the second
starts the page server alone, and the third starts the worker alone. A fourth
argument on the stack script, and a fifth on the page script, sets the model
folder, so a check can point the preview at an empty folder.

The capture route and the speech worker take their words from the local speech
engine while its model file sits in the ignored `models` folder, and from the
scripted engine otherwise. Every saved entry names that engine in plain words
under its stamp, and the status line names the engine after a note lands. The
capture status also names the engine before a note starts. The worker health
path and the page payload carry the same engine name, model presence flag, and
runtime presence flag, and both read them from the machine on each request.
A fresh clone holds no weights, so every step above stays the same from one
machine to the next. To try the local engine, install a
speech runtime, put its model file under `models` as `ggml-base.en.bin`, and
record a note in the page or post a recording to the capture route. The runtime
name lives in `transcription.local.runtime` of `src/settings/config.js` and
reads `whisper-cli` by default. The engine writes one word list per window
under `var/transcripts` and removes each file once the record holds the words.
The worker reads every window through the local engine while the model file is
in place, so a note recorded in the page then carries the local words. A
runtime that fails or reads below the confidence threshold on any window stops
the note, the worker removes its job folder before it answers, and the
recording stays in the recordings folder beside the plain error.

### The local speech check

1. Install the local speech runtime on the path and place its model file under
   `models` as `ggml-base.en.bin`. Run `npm run verify:speech`. The script
   prints one JSON block with `ok` set to true, the engine readiness, the
   runtime command and resolved path, the version line, the model path, and the
   word list shape. The shape names the container, the segment count, and the
   word count.
2. Pass a recorded clip as the first argument, for example
   `node scripts/verify-local-speech.js var/sample-note.wav`. The second
   argument sets the data root and the third sets the model folder, so a check
   can run against a temporary root without touching a person's notes. A
   runtime that prints no version line reports `version` as null and the check
   still passes when the word list is valid.
3. Move the model file out of the model folder and run the command again. The
   block reads `ok` false, the code `transcription.weights-missing`, and the
   command exits with code one. Put the model file back.
4. Point `transcription.local.runtime` at a missing command, or hide the
   runtime from the path, and run the command again. The block reads `ok`
   false with the code `transcription.runtime-failed` and exits with code one.
   Restore the runtime name after the check.
5. Run `npm run test:unit` and `npm run test:integration`. The focused tests
   cover a runtime that writes malformed output, a runtime that runs past its
   time limit, and a probe that leaves no file behind under the data root.
   The script prints one JSON block on every run and uses the same readiness
   sentence that the capture band reads before a note starts.

### The browser checks

1. Install the browser binaries once with `npx playwright install chromium
   webkit`.
2. Run `npm run test:ui`. The run starts one stack per viewport, drives the page
   in a desktop browser, a mobile Chrome profile, and a mobile Safari profile,
   and reports thirty passing checks. The two chromium viewports record
   through a fake capture device, close the worker with a routed answer to check
   the waiting clip and the retry, and the mobile Safari profile shows the one
   plain sentence instead. Each viewport reads its model weights from an empty
   folder under its own data root, so a check records through the scripted
   engine even on a machine that holds a speech model. The checks also read the
   engine line for a local note and for a sample note in every viewport, and
   they read the capture status for the sample, ready, and unavailable states
   in every viewport.
3. Run `npm run test:ui:watch` for the interactive mode, where a check steps
   forward on a click.
4. Run `npm run test:ui:report` to open the report of the last run.
5. In Visual Studio Code, open the Testing view and press run beside a project
   name. The same checks run from there when the browser check extension is
   installed.

The run keeps its traces, its screenshots, its report, and one data root per
viewport under `var/ui-artifacts`, which git ignores. The three viewports run at
the same time, each on a page port after the one in the settings and a worker
port that starts after every page port, and a viewport never reads a note that
another one wrote. A failed check prints the path of its trace, and
`npx playwright show-trace` opens that file.

### A device check without the full studio

No native shell exists yet, so a device check waits for the first packaged
build. When it arrives, the steps below cover it from a terminal.

1. Install the Android command line tools, then run `sdkmanager` once to accept
   the licences and to fetch the platform tools.
2. Create an emulator with `avdmanager`, then start it with `emulator` from the
   terminal. No studio window has to be open.
3. Connect a physical phone over a cable, confirm it with `adb devices`, install
   a build with `adb install`, and read the log with `adb logcat`.
4. Repeat steps four to eight of the preview part on the device, because a
   device check covers the touch targets and the webview that a browser profile
   only imitates.

## Part five: the tracked tree

1. Run `git status --short`. The list holds the changed and added source, test,
   script, and document files, and no entry for `var` or for `agentnotes`.
2. Run `git check-ignore -v agentnotes var node_modules var/ui-artifacts`. Each
   path shows the line of `.gitignore` that keeps it out.
