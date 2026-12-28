# Manual Verification Steps

- Date: 2026-12-27

The steps below check the two chains against real files. A reader runs them
after a change that touches the audio path, the text path, the arithmetic, or
the export.

## What the repository holds now

The repository holds the modules under `src/` and the two demo scripts under
`scripts/`. There is no recording screen yet, so the first step captures audio
with any recorder the device or the emulator already provides and copies the
file onto the computer. The demo script replays a stored transcript for the
words, so the words in the record come from the demo script and the format, the
duration, the sample rate, and the channel count come from the audio file
itself. A real speech engine takes the place of the replay engine later through
the same three members.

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

Open both paths printed by the script.

- [ ] The heading matches the printed title and holds no filler word.
- [ ] The paragraph under the heading is the preface, and it holds whole
      sentences taken from the note.
- [ ] `## Transcript` holds the cleaned text, so `Um` and `Basically` are gone
      and the capital letter after the full stop is back. The printed
      `wordCount` matches the words on that line, which reads 19 for the demo
      script.
- [ ] `## Grammar notes` lists one bullet per finding, or the line that says no
      notes were raised.
- [ ] `## Habit prompts` lists the daily prompt and the weekly prompt, both
      naming the title.
- [ ] `## Timeline` lists `record.created` and `record.transcribed`, and the
      transcribed line sits second.
- [ ] `## Recording` shows the duration in milliseconds, the sample rate in
      hertz, and `1 channel` for a mono file.
- [ ] `Record id` matches the printed id, and the export format version reads
      `1`.
- [ ] The JSON file holds the same title, transcript, and ids, with keys in
      sorted order.
- [ ] The `lowConfidence` list is empty when every word clears the threshold,
      and the JSON notes `reviewSuggested: false` with it.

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

Open `var/food-logs/food-log-2026-12-28.md` and the JSON beside it.

- [ ] Each items line names the label, the amount with two decimals, the unit,
      the kilocalories, and the rung that answered.
- [ ] `## Unresolved items` says none were left when the list is empty.
- [ ] `## Daily total` shows the kilocalories, the item count, and the
      unresolved count.
- [ ] The closing line states the thousandth rule.
- [ ] The JSON holds the scaled value beside the decimal value for every item
      and for the total.

### Step 3. Change one spoken line

Open `scripts/demo-food-log.js`, add `and half a cup of milk` to the end of the
first line, and run the demo again.

- [ ] A second milk entry appears at 76.8 kilocalories, which is half of a cup
      of 240 millilitres at 0.64 kilocalories per millilitre.
- [ ] That second milk entry reads `matched from cache`, because the first milk
      of the run stored the row and the later lookup was served from the store.
- [ ] The total rises by exactly the same 76.8, from `951.3` to `1028.1`.

Replace the added phrase with `and 1.5 cups of milk` and run the demo again.

- [ ] The second milk entry reads 230.4 kilocalories, and the total reads
      `1181.7`.

Replace the added phrase with `and one and a half cups of milk` and run the demo
again.

- [ ] The second milk entry reads 76.8 kilocalories, the same as half a cup.
      The spoken `and` separates two items, so the phrase `one` holds no food
      word and the phrase `a half cups of milk` logs half a cup.

A mixed number such as `one and a half cups` is not read as one and a half,
because a spoken `and` separates two items in the phrase rules. A fraction is
spoken as `half a cup`, and a mixed number is spoken as a decimal such as
`1.5 cups`.

Revert the line after the check.

### Step 4. Check the two unresolved reasons

Add `and two slices of dragonfruit` to the first line and run the demo again.

- [ ] The item lands under `## Unresolved items` as `dragonfruit` with the
      reason `unknown-food`. The slice unit is a known unit, so the label holds
      the food word alone.
- [ ] The daily total does not move.

Then replace that phrase with `and a cup of rice` and run the demo again.

- [ ] The item lands under `## Unresolved items` with the reason
      `unit-mismatch`, because a cup holds volume and the rice row is held in
      grams.
- [ ] The daily total still does not move.

Revert the line after the check.

## Part three: the test run

1. Run `npm run test:unit`. The twelve files hold 74 tests and all of them pass
   in about one second.
2. Run `npm run test:integration`. The three files hold 17 tests and all of them
   pass.
3. Run `npm run test:e2e`. The two files hold 4 tests and all of them pass.
4. Run `npm test`. One line reports 95 tests, 95 passing, and 0 failing.

## Part four: the tracked tree

1. Run `git status --short`. The list holds the changed and added source, test,
   script, and document files, and no entry for `var` or for `agentnotes`.
2. Run `git check-ignore -v agentnotes var`. Both paths show the line of
   `.gitignore` that keeps them out.
