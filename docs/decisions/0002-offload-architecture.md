# Decision 0002: The Offload Modules and Their Pipeline

- Status: accepted
- Date: 2026-12-27

## Context

A spoken note arrives as an audio file on the local machine. Turning that file
into a readable record takes several steps: read the file, ask a speech engine
for words, drop the spoken fillers, check the sentences, pick a title and a
preface, build a record, and write the two export files. Each step gives the
same answer for the same input, so a test can pin it down and a later reader
can follow it. No step asks a remote service for words or titles.

This record names every module, the data each one holds, the rules it applies,
and the caller of every function.

## Shape of the code

The modules sit in layers, and a layer reads only from the layers below it.

- `src/settings/config.js` holds every setting: the audio formats, the filler
  word list, the confidence thresholds, the export folder names, and the file
  name prefixes.
- `src/settings/feature-flags.js` reads the flag block of the settings.
- `src/shared/` holds helpers with no knowledge of notes: errors, time stamps,
  word splitting, and stable JSON.
- `src/audio/` reads the audio file and turns an engine reply into a transcript.
- `src/text/` cleans the words and picks a title and a preface.
- `src/records/` builds the record, the habit check-in prompts, the Markdown,
  the JSON, and the file writes.
- `src/pipeline/offload-pipeline.js` runs the steps in order.
- `scripts/demo-offload.js` runs the whole chain against a real audio file.

The settings module sits at the bottom because a change to a threshold or a
folder name must touch one line and reach every caller.
`docs/coding-standards.md` states the same rule under Settings.

## Data structures

### The clip descriptor

`ingestAudio` in `src/audio/audio-ingest.js` returns a frozen object.

    {
      id: 'errand-note-2026-12-27T09-15-00-000Z',
      filePath: 'recordings/errand-note.wav',
      format: 'wav',
      mimeType: 'audio/wav',
      byteLength: 32044,
      recordedAt: '2026-12-27T09:15:00.000Z',
      sampleRateHz: 16000,
      channelCount: 1,
      durationMs: 1000
    }

The three audio facts are null for a format whose header is not read, such as
`m4a`. The id is built from the file name slug and the record stamp, so a clip
id never holds a colon or a full stop.

### The transcript

`transcribeClip` in `src/audio/transcription-adapter.js` returns a frozen
object: `engineName`, `clipId`, `text`, `segments`, `lowConfidence`,
`lowConfidenceRatio`, `confidenceAverage`, and `reviewSuggested`. One segment
holds `index`, `text`, `startMs`, `endMs`, `confidence`, and `words`, and one
word holds `text`, `confidence`, and `lowConfidence`. `reviewSuggested`
turns on when the share of low confidence words passes
`transcription.maxLowConfidenceRatio`.

### The filler result

`removeFillers` in `src/text/filler-removal.js` returns `text`, `removals`,
`removedCount`, and `removedWordCount`. One removal holds the `phrase`, its
`position` in the source text, the `original` text, and its `wordCount`.

### The grammar analysis

`analyseGrammar` in `src/text/grammar-heuristics.js` returns `findings` and
`summary`. One finding holds `code`, `severity`, `position`, and `message`.
`summary` holds `total`, `warnings`, and `info`.

### The extractive summary

`generateExtractive` in `src/text/extractive-titling.js` returns `title`,
`preface`, `titleTokens`, `prefaceSentences`, `rankings`, and `statistics`. One
token entry holds `token`, `score`, `frequency`, `sentenceCount`, and
`firstSentence`, and one sentence entry holds `sentenceIndex`, `text`, `score`,
and `candidateCount`.

### The record

`buildRecord` in `src/records/record-builder.js` returns one object with
`schemaVersion`, `id`, `createdAt`, `audio`, `transcript`, `grammar`, `title`,
`preface`, `titleTokens`, `events`, and `habitPrompts`. The record carries the
cleaned transcript text, so the exported file never shows the fillers. The
`events` list holds one entry per timestamped step: `record.created` with the
clip id, and `record.transcribed` with the engine name and the segment count.
`habitPrompts` holds one entry per template with `id`, `cadence`, `text`, and
`source`.

### The export result

`writeRecordExport` in `src/records/export-writer.js` returns `folder`,
`markdownPath`, `jsonPath`, `markdown`, `json`, and `bytes`, which holds the
byte length of each file. The byte lengths come from the written strings, so a
test can compare them against the files on disk.

## Algorithms

### Reading a WAV header

`parseWavHeader` walks the RIFF chunks from offset 12. It reads the `fmt ` chunk
for the audio format, the channel count, the sample rate, the byte rate, the
block size, and the bit depth. It reads the `data` chunk size and steps over
the chunk bodies, padding an odd chunk size by one byte. The duration in
milliseconds is the data size times one thousand divided by the byte rate,
rounded to the nearest whole millisecond. A buffer without the `RIFF` and `WAVE`
marks or without either chunk fails with a named error code. A format such as
`m4a` is not read, so its clip descriptor carries null for the three audio
facts.

### Filler removal

1. `buildFillerPhraseList` merges the phrase list and the single word list,
   drops repeats, and sorts the result by word count from long to short, then
   by word. The long phrase is tried first, so `you know` leaves as one removal
   and never as two.
2. The source text is split into word tokens with their start index.
3. At each token, the first phrase that matches wins and the scanner steps over
   the whole phrase. Every match becomes a removal record and a source span.
4. The spans are cut out of the source text in one pass.
5. `tidyAfterRemoval` repairs the joins: it collapses spaces, pulls a
   punctuation mark back to the word it follows, collapses a run of marks to
   the strongest one, trims leading marks, capitalises the letter after a
   sentence mark, and capitalises the first letter.

### Grammar heuristics

`analyseGrammar` applies six checks and reports a code for each.

- `double-space` at info level for a run of two or more spaces in the raw text.
  The position is the index of the first such run.
- `empty-text` at warning level when no word remains after the whitespace is
  trimmed. This check ends the pass, so a whitespace only note reports
  `double-space` and `empty-text`, and an empty string reports only
  `empty-text`.
- `missing-terminal-punctuation` at warning level for a sentence that does not
  end in a full stop, a question mark, or an exclamation mark.
- `lowercase-start` at info level for a sentence that starts with a lower case
  letter.
- `long-sentence` at info level for a sentence longer than
  `grammar.maxSentenceWords` words.
- `repeated-word` at warning level for the same word twice in a row, ignoring
  case.

Findings are sorted by position, then by code, so two runs give the same list.
`summariseFindings` counts the warnings and the rest as info.

### Extractive titling

`buildTokenStatistics` counts every candidate word across the sentences. A word
is a candidate when it is at least `titling.minimumTokenLength` characters long,
does not consist of digits only, and is not in `titling.stopWords`. A word that
appears three times inside one sentence counts three times for the term
frequency and once for the sentence count.

`rankTopicTokens` gives every candidate one score.

    score = termFrequency x spreadWeight x positionWeight

- `termFrequency` is the word count divided by the count of all candidate word
  occurrences.
- `spreadWeight` is one plus the share of sentences that hold the word, so a
  word that reaches several sentences outranks a word repeated inside one
  sentence.
- `positionWeight` is `titling.positionDecay` raised to the index of the first
  sentence that holds the word, so an early mention outranks a late one at equal
  count.

Ties break by the earliest sentence, then by the word itself. `buildTitle` takes
the top `titling.titleWordCount` words, orders them by first sentence and then
by word, and lower cases them. An empty note yields `Untitled note`.

### Extractive preface

`buildPreface` scores each sentence by the scores of its distinct candidate
words divided by the square root of its word count, so a long sentence does not
win on length alone. The scores are rounded to five decimal places. The top
`titling.prefaceSentenceCount` sentences are kept and returned in reading
order, and the preface text is their join.

### Record and export rendering

`renderRecordMarkdown` writes the title as the top heading, then the preface,
`## Transcript`, `## Grammar notes` with one bullet per finding or a line that
says none were raised, `## Habit prompts`, `## Timeline`, and `## Recording`
with the file, the format, the duration, the sample rate, and the channel
count. It closes with the record id and the export format version. A missing
audio fact prints as `unknown`, and the channel word follows the count, so one
channel reads `1 channel`. `renderRecordJson` passes the record through
`renderStableJson`, which sorts every key so that two runs over the same note
give the same bytes. `writeRecordExport` builds both file names from the record
stamp, asks the writer for the folder, and writes both files through the same
writer object. A test passes a stand in writer and checks the calls without
touching the disk.

## Function inventory

### `src/settings/config.js`

- `mergeSettings` merges an override into a base settings object and recurses
  while both sides are plain objects. A value that is not a plain object, such
  as a string or an array, fails with `settings.override-invalid`. Callers:
  `loadSettings`.
- `loadSettings` merges an override into the default settings and freezes every
  level of the result, so a later line cannot change a shared value. Callers:
  both demo scripts and every test that needs a data root.
- `getFormatSpec` returns the format record for one format name and fails with
  `audio.unsupported-format` on an unknown name. Callers: `ingestAudio`.
- `listSupportedFormats` lists the allowed format names in configured order.
  Callers: the settings test.
- `resolveDataPath` joins the data root with further path parts. Callers:
  `resolveExportFolder`.
- `resolveExportFolder` returns the absolute folder for the export kind
  `records` or `food-logs` and fails with `settings.unknown-export-kind` on any
  other kind. Callers: `buildRecordFilePaths` and the food log path builder.

The default settings hold the data root `var`, the model folder `models`, the
allowed formats, the size and duration limits, the three transcription
thresholds, the local engine block with its runtime name, model file, output
folder, and time limit, the fallback engine name, the filler lists, the
sentence word limit, the titling counts and stop words, the recordings folder
with its file name prefix and its name attempt limit, the export folder names
and file name prefixes, the habit check-in templates, the nutrition cache
lifetime, and the flag block.

### `src/settings/feature-flags.js`

- `listFlags` lists the flag names. Callers: the settings test.
- `isFeatureEnabled` reads one flag and fails with `flags.unknown-flag` on an
  unknown name. Callers: `requireFeature`.
- `requireFeature` stops the caller with `flags.disabled` while the flag is off.
  Callers: the meal pipeline in decision 0003.

### `src/shared/`

- `AppError` carries a code, a message, and a details object, so a test can
  assert on one code. `isAppError` tells a handled failure from an unexpected
  one, and `fail` throws a named error in one line.
- `toDate`, `toIsoTime`, `toDateOnly`, and `formatStamp` turn any time value
  into the one shape each caller needs. `formatStamp` replaces the colon and
  the full stop, so a stamp can sit inside a file name. Callers: `ingestAudio`,
  `buildClipId`, `buildRecord`, `addRecordEvent`, `buildRecordFilePaths`,
  `buildHabitPrompts`, and the food log export.
- `normaliseWhitespace`, `tokeniseWords`, `splitIntoSentences`, and
  `capitaliseFirstLetter` are the reading helpers shared by the text modules and
  the transcription adapter.
- `sortKeysDeep` and `renderStableJson` give an export its fixed key order.
  Callers: `renderRecordJson` and the food log JSON renderer.

### `src/audio/audio-ingest.js`

- `detectAudioFormat` matches the lower case extension against the configured
  formats and fails with `audio.unsupported-format`. Callers: `ingestAudio` and
  the ingest test.
- `parseWavHeader` walks the RIFF chunks and returns the format fields and the
  duration. It fails with `audio.wav-header-too-short`,
  `audio.wav-signature-missing`, `audio.wav-format-missing`, or
  `audio.wav-data-missing`. Callers: `ingestAudio` and the ingest test.
- `buildClipId` builds the slug and stamp id. Callers: `ingestAudio` and the
  ingest test.
- `ingestAudio` checks the path, the format, the byte size, and the shortest
  duration, reads the header where the format allows it, and returns the frozen
  clip descriptor. It fails with `audio.path-missing`, `audio.size-invalid`,
  `audio.size-too-large`, and `audio.duration-too-short`. Callers: the offload
  pipeline integration test, the end to end test, and the demo script.

### `src/audio/transcription-adapter.js`

- `assertEngineContract` checks the name, `supportsFormat`, and `transcribe`
  members and fails with `transcription.engine-invalid`,
  `transcription.engine-name-missing`,
  `transcription.engine-format-check-missing`, or
  `transcription.engine-transcribe-missing`. Callers: the registry `register`
  method, `transcribeClip`, and `createScriptedEngine`.
- `createEngineRegistry` keeps engines by name and exposes `register`,
  `resolve`, `has`, and `list`. `resolve` fails with
  `transcription.engine-unknown`. Callers: entry points that choose an engine,
  and the adapter test.
- `selectEngine` walks the choices in order, skips a name that the registry does
  not hold, and asks a choice for its ready check before it answers. It fails
  with `transcription.no-engine-ready` when no choice is ready. Callers: the
  preview capture step and the adapter test.
- `normaliseTranscript` drops segments below `transcription.segmentThreshold`,
  marks words below `transcription.wordThreshold`, joins the kept text, and
  counts the low confidence words and the average confidence. It fails with
  `transcription.empty-result` when the engine sends no segment and with
  `transcription.below-threshold` when every segment is dropped. Callers:
  `transcribeClip` and the adapter test.
- `transcribeClip` checks the engine and the format, awaits the engine, and
  returns the frozen transcript. It fails with
  `transcription.format-unsupported`. Callers: `runOffloadPipeline` and the
  adapter test.

### `src/audio/scripted-engine.js`

- `createScriptedEngine` takes a name, a format list, and a script map keyed by
  clip path or clip id. `transcribe` replays the stored segments and fails with
  `transcription.script-missing` when no script is stored. The engine is checked
  by `assertEngineContract` before it is returned. Callers: the tests and the
  demo script.

### `src/audio/local-speech-engine.js`

- `modelWeightsPath`, `hasModelWeights`, `resolveSpeechRuntimePath`, and
  `hasSpeechRuntime` read the configured model file and the runtime on the path.
  The runtime lookup returns the resolved path or null, and the boolean check
  reports whether that path exists. Callers: the preview capture step, the
  worker health check, the runtime check, and the engine test.
- `runRuntimeProcess` starts the speech runtime with the configured arguments
  and waits for it. It can capture standard output and standard error as one
  trimmed string for a version check. It fails with
  `transcription.runtime-failed` when the runtime cannot start or stops with a
  failing code, and with `transcription.runtime-timeout` when the time limit
  passes. Callers: `createLocalSpeechEngine` as its default runner, the runtime
  check, and the engine test.
- `tokensToWords` groups runtime tokens into words, opens a new word at each
  token that starts with a space, drops special tokens such as a time mark, and
  averages the token chance for each word. Callers: `segmentsFromRuntime` and
  the engine test.
- `segmentsFromRuntime` and `parseRuntimeJson` turn the word list that the
  runtime writes into the segments that the adapter reads, with the offsets in
  milliseconds and the average word chance as the segment confidence. They fail
  with `transcription.runtime-output-invalid` when the file is missing, is not
  JSON, or holds no transcription list. Callers: `createLocalSpeechEngine` and
  the engine test.
- `createLocalSpeechEngine` builds the engine from the name, the format list,
  the runtime name, the model file, the output folder, and the time limit in
  the settings. A missing model file fails with
  `transcription.weights-missing` before the runtime is called. The runtime
  call and the file check can be replaced, so no test needs a speech model.
  Callers: the preview capture step and the adapter and engine tests.

### `src/text/filler-removal.js`

- `buildFillerPhraseList` returns the sorted phrase list. Callers:
  `removeFillers` and the filler test.
- `matchesPhraseAt` and `collapsePunctuationRun` are helpers inside the file.
- `tidyAfterRemoval` repairs the joins after a removal. Callers: `removeFillers`
  and the filler test.
- `removeFillers` returns the cleaned text and the removal records. Callers:
  `runOffloadPipeline` and the filler test.

### `src/text/grammar-heuristics.js`

- `summariseFindings` counts the findings by severity. Callers: `analyseGrammar`
  and the grammar test.
- `analyseGrammar` runs the six checks and returns the sorted findings. Callers:
  `runOffloadPipeline` and the grammar test.
- `listFindingCodes` returns the unique codes in order of appearance. Callers:
  the grammar test.

### `src/text/extractive-titling.js`

- `isCandidateToken` applies the length, digit, and stop word filter. Callers:
  `buildTokenStatistics` and the titling test.
- `buildTokenStatistics` returns the sentences and the per word counts. Callers:
  `rankTopicTokens` and the titling test.
- `rankTopicTokens` applies the score formula and sorts the words. Callers:
  `buildTitle`, `buildPreface`, `generateExtractive`, and the titling test.
- `buildTitle` returns the title text and the chosen words. Callers: the titling
  test.
- `buildPreface` returns the preface text and the chosen sentences. Callers: the
  titling test.
- `generateExtractive` returns the title, the preface, the token entry list, the
  preface sentence list, the top ten word ranking with the sentence count, and
  the two statistics counts. Callers: `runOffloadPipeline`.

### `src/records/habit-prompts.js`

- `interpolateTemplate` fills `{title}` and `{date}` and leaves any other
  placeholder in place. Callers: `buildHabitPrompts` and the record test.
- `buildHabitPrompts` turns each settings template into a frozen prompt with its
  id, cadence, text, and the source `record`. Callers: `buildRecord` and the
  record test.

### `src/records/record-builder.js`

- `buildRecord` takes the clip, the transcript, the grammar analysis, the
  extractive summary, the settings, and the time, and returns the record. It
  copies the clip facts, trims the segment list to the export fields, records
  the low confidence words, and adds the two timeline events. Callers:
  `runOffloadPipeline` and the record test.
- `addRecordEvent` returns a copy of the record with one more event and fails
  with `record.event-type-missing` when the type is empty. Callers: the record
  test and any later screen that marks a note as done.
- `listRecordEvents` returns the timeline as `at type` lines. Callers: the
  record test.

### `src/records/record-markdown.js`

- `renderRecordMarkdown` renders one record as Markdown and ends with a newline.
  Callers: `writeRecordExport` and the export test.
- `summariseRecord` returns the word count, the finding count, the prompt count,
  and the event count. Callers: the export test and any list screen.

### `src/records/record-json.js`

- `renderRecordJson` renders one record as stable JSON. Callers:
  `writeRecordExport` and the export test.

### `src/records/export-writer.js`

- `buildExportFileName` joins a prefix, a stamp, and an extension with hyphens.
  Callers: `buildRecordFilePaths` and the food log export.
- `buildRecordFilePaths` returns the folder and the two record paths under the
  data root. Callers: `writeRecordExport` and the export test.
- `fileSystemWriter` holds `ensureFolder` and `writeTextFile` over the file
  system promises. Callers: `writeRecordExport` as the default writer.
- `writeRecordExport` renders both files, asks the writer for the folder, writes
  the two files, and returns the paths and the byte lengths. Callers:
  `runOffloadToExport` and the export test, which passes a stand in writer.

### `src/pipeline/offload-pipeline.js`

- `runOffloadPipeline` runs the six stages in order and returns the frozen
  record, the filler result, and one entry per stage with its count or title.
  Callers: `runOffloadToExport`, the pipeline integration test, and the end to
  end test.
- `runOffloadToExport` adds the export call and returns the export result
  together with the pipeline result. Callers: the end to end test and the demo
  script.

## Cross file interactions

The call chain for one note reads from top to bottom.

1. `ingestAudio` reads the settings for the format list, the size limit, and the
   shortest duration, then reads the header through `getFormatSpec`.
2. `runOffloadPipeline` hands the clip to `transcribeClip`, which checks the
   engine contract and normalises the result with the three confidence
   thresholds.
3. `removeFillers` reads the filler lists and hands the cleaned text to
   `analyseGrammar` and to `generateExtractive`, each of which reads its own
   settings block.
4. `buildRecord` calls `buildHabitPrompts`, which reads the habit templates, and
   stamps the record with `formatStamp` and `toIsoTime`.
5. `writeRecordExport` calls `buildRecordFilePaths`, which calls
   `resolveExportFolder`, then renders the Markdown and the JSON and writes both
   through the writer.

Every stage returns a frozen object or a value copy, so a later stage cannot
change an earlier result. Every failure is an `AppError` with a dotted code, so
a caller can show one message per code.

## File inventory

| Path | Holds |
| --- | --- |
| `src/settings/config.js` | Format table, defaults, merge, load, paths |
| `src/settings/feature-flags.js` | Flag readers and the epic gate |
| `src/shared/app-error.js` | The error class and its two helpers |
| `src/shared/time.js` | Time normalisation and the file name stamp |
| `src/shared/text-utils.js` | Whitespace, words, sentences, first letter |
| `src/shared/json-utils.js` | Deep key sort and stable JSON text |
| `src/audio/audio-ingest.js` | Format check, WAV header, clip id, ingest |
| `src/audio/transcription-adapter.js` | Engine contract, registry, filter |
| `src/audio/scripted-engine.js` | Replay engine for tests and the demo |
| `src/audio/local-speech-engine.js` | Runtime call, token words, segments |
| `src/text/filler-removal.js` | Phrase list, span removal, tidy pass |
| `src/text/grammar-heuristics.js` | Six checks, summary, code list |
| `src/text/extractive-titling.js` | Word ranking, title, preface |
| `src/records/habit-prompts.js` | Template fill and check-in prompts |
| `src/records/record-builder.js` | Record shape, events, list helpers |
| `src/records/record-markdown.js` | Markdown render and record summary |
| `src/records/record-json.js` | Stable JSON render |
| `src/records/export-writer.js` | File names, folders, writer, export call |
| `src/pipeline/offload-pipeline.js` | Stage order and export entry point |
| `scripts/demo-offload.js` | Real file run from ingest to export |

## Tests for this chain

Unit tests cover settings, ingest, the adapter, filler removal, grammar
heuristics, titling, the record builder, and the export rendering. The pipeline
integration test runs the whole chain with a scripted engine and a stand in
writer. The end to end test writes real files under a temporary data root and
reads them back. Decision 0003 records what each layer guards against.

## Manual verification

`docs/manual-verification.md` holds the step list for a real audio file. The
short form is:

1. Record a short note on the device and copy the file into the project.
2. Run `npm run demo:offload` and read the printed record id, the title, and the
   two file paths.
3. Open both files under `var/records` and check the title, the cleaned
   transcript, the grammar bullets, the prompts, the timeline, and the facts.
4. Run `npm run test:unit`, `npm run test:integration`, and `npm run test:e2e`.

## Consequences

A new setting reaches the whole chain through one line in
`src/settings/config.js`. A new speech engine needs only the three members of
the engine contract. The capture path already picks the local speech engine
while its model file sits in the ignored `models` folder and the scripted
engine otherwise, so the registry takes a third engine without a change to the
pipeline. The trade is that the ranker is fixed and cannot learn from a title
that a person edits by hand; a later decision would need to add a correction
step.
