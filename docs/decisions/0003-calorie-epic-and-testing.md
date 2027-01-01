# Decision 0003: The Calorie Epic and the Test Layers

- Status: accepted
- Date: 2026-12-27

## Context

A spoken note can also describe a meal, for example `two eggs and one cup of
milk`. A food log needs a number per item and a daily total, and a total that
drifts by one thousandth of a kilocalorie makes a day look wrong. The epic runs
behind the `calorieEpic` flag so that the memo chain stays useful while the
nutrition table, the unit table, and the remote lookup are still maturing.

This record covers the meal modules, the arithmetic they rely on, the source
ladder that looks up a food, the export files, and the guarantee each test layer
holds. Decision 0002 records the memo chain.

## Gating

`createNutritionCache`, the meal modules, and the export writer hold no flag
check. The gate sits on the two entry points in `src/meals/meal-pipeline.js`.

- `logMealFromTranscript` calls `requireFeature(settings, 'calorieEpic')` before
  any other line.
- `runCalorieEpic` calls the same check once more, so a caller that reaches the
  epic through the driver cannot slip past the gate.

The flag defaults to `false` in `src/settings/config.js`. The demo script
passes `flags: { calorieEpic: true }` when it loads the settings. A caller that
runs the epic with the flag off receives `flags.disabled`.

## Shape of the code

The meal modules sit in `src/meals/` and read only from `src/shared/` and
`src/settings/`.

- `exact-arithmetic.js` holds the scaled number rules and has no other meal
  import.
- `unit-conversion.js` holds the unit table and calls `roundHalfUpDivide`.
- `meal-tokens.js` reads a transcript phrase and calls `toScaled` and
  `resolveUnitWord`.
- `nutrition-cache.js` holds the timed token cache and imports nothing.
- `nutrition-table.js` holds the bundled food rows and imports nothing.
- `nutrition-source.js` joins the cache, the remote lookup, and the local table
  into one lookup object.
- `intake-totals.js` turns a quantity and a food row into kilocalories and
  builds the day report.
- `food-log-export.js` renders and writes the two food log files.
- `meal-pipeline.js` runs the three steps per transcript and the day report.

## Data structures

### The parsed phrase

`normaliseMealTranscript` in `src/meals/meal-tokens.js` returns `phrases`,
`searchTokens`, and `skipped`. One phrase holds:

    {
      source: 'two eggs',
      foodToken: 'egg',
      foodLabel: 'egg',
      quantity: { amountScaled: 2000, unit: null }
    }

`amountScaled` is a whole number of thousandths, so `two` is `2000`. `unit` is
null when the speaker named no unit; the food row then supplies one.

### The food entry

`mapFoodEntry` in `src/meals/nutrition-source.js` returns `token`, `label`,
`unit`, and `kcalPerUnitScaled`. The local table holds rows such as
`{ token: 'egg', label: 'egg', unit: 'piece', kcalPerUnit: 72 }` and
`{ token: 'rice', label: 'cooked rice', unit: 'gram', kcalPerUnit: '1.3' }`. The
kilocalories may be written as a number or as a string, and the mapper turns
either into a scaled whole number.

### The lookup result

`source.lookup` returns three shapes:
`{ ...entry, found: true, source: 'cache' | 'remote' | 'local' }` or
`{ found: false, token, source: 'none' }`. The source field tells the log which
rung of the ladder answered.

### The logged item

`logMealFromTranscript` returns `at`, `items`, `unknown`, and `searchTokens`.
One item holds `at`, `label`, `foodToken`, `quantityScaled`, `unit`,
`kcalScaled`, and `source`. One unknown entry holds `label` and a `reason` of
`unknown-food` or `unit-mismatch`.

### The day report

`buildDailyReport` in `src/meals/intake-totals.js` returns `date`, `items`,
`unknown`, and `totals`. Each item carries both the scaled value and its decimal
form: `quantityScaled` beside `quantity`, and `kcalScaled` beside `kcal`.
`totals` holds `kcalScaled`, `kcal`, `itemCount`, and `unknownCount`.

### The export result

`writeFoodLogExport` returns the folder, both paths, both rendered texts, and
the byte length of each file. The shape matches the record export, so one writer
serves both.

## Algorithms

### Fixed point arithmetic

`exact-arithmetic.js` holds every amount as a whole number of thousandths, with
`scaleFactor` set to 1000. Two rules follow.

- `toScaled` multiplies by the scale and rounds to the nearest whole number, and
  it refuses a value that is not a finite number with
  `arithmetic.value-invalid`.
- `roundHalfUpDivide` divides a `BigInt` numerator by a `BigInt` denominator,
  doubles the remainder to decide the half, and returns a whole number. A zero
  denominator fails with `arithmetic.divide-by-zero`.

`addScaled` checks that every input and every partial sum stays inside the safe
integer range and fails with `arithmetic.overflow` otherwise. `multiplyScaled`
multiplies two scaled values and divides by the scale, so the result stays
scaled. `divideScaled` multiplies by the scale first, so the result stays
scaled too. `subtractScaled` negates the right side and calls `addScaled`.
`fromScaled` and `formatScaled` are the only places a decimal appears.

A plain floating point sum of `0.1` plus `0.2` shows a long tail, and a day of
such sums moves a total by a visible amount. Whole thousandths keep every sum
exact up to the last rounding step.

### Unit conversion

`unitTable` holds one row per unit with a dimension and a factor at
`unitScale` of 10000, so one gram is 10000, one kilogram is 10000000, and one
cup is 2400000. `unitAliases` maps the common spellings, including `milliliter`
beside `millilitre` and `kilo` beside `kilogram`.

`convertAmount` refuses a non whole scaled amount with `units.amount-invalid`,
refuses an unknown unit with `units.unknown-unit`, and refuses a change of
dimension with `units.dimension-mismatch`, so a cup never becomes grams.
Otherwise it multiplies by the source factor and divides by the target factor in
one half up step, so a single rounding error cannot grow across conversions.

### Reading a meal phrase

1. `splitMealPhrases` lower cases the transcript and splits it on a comma, a
   semicolon, or the words `and`, `plus`, and `with`.
2. Each phrase is tokenised, and `parseQuantity` reads the leading quantity:
   a number word, a numeric literal, `hundred` as a scale, and a fraction word
   such as `half`, `quarter`, or `third`. The pattern `and a half` and a bare
   `a` before a fraction continue the same amount, so `one and a half` gives
   1500.
   That rule holds inside one phrase, and step one runs before it, so a spoken
   `and` splits the phrase first. Consequences states the limit that follows.
3. An article such as `a`, `an`, `some`, `the`, or `my` ahead of a quantity is
   skipped.
4. The next word is matched against `unitAliases`. A match becomes the unit, and
   connector words are skipped after it.
5. The remaining words, minus connectors, are singularised with
   `singulariseWord` and joined with hyphens into `foodToken`. The spaced form
   becomes `foodLabel`.
6. A phrase with no food word lands in `skipped`, and `searchTokens` holds each
   distinct food token once, in order.

### Looking up a food

`createNutritionSource` builds one object over a cache, an optional remote
source, and a local table. `lookup` walks three rungs in this order.

1. The cache. A fresh entry returns with the source `cache` and raises
   `cacheHits`.
2. The remote source, when one was supplied. A well formed entry is cached and
   returns with the source `remote` and raises `remoteHits`. A thrown error, or
   a reply that `mapFoodEntry` refuses, raises `remoteFailures` and the rung is
   left uncached, so a malformed reply never poisons a later lookup.
3. The local table. A row is cached and returns with the source `local`, and
   raises `localFallbacks` when a remote call was attempted first.

A token that no rung finds raises `misses` and returns `found: false`.

The cache holds the time each entry was stored. `get` drops an entry whose age
passes `ttlMs` from `settings.nutrition.cacheTtlMs`, so a corrected remote row
reaches the log after the lifetime ends. The source keeps six counters and
returns a copy from `getStatistics`.

### Item calories and the day total

`computeItemCalories` converts the amount into the unit of the food row, then
multiplies by the row value. A meal with no stated unit uses the row unit
directly, so `two eggs` gives two pieces at 72 kilocalories and lands on 144.

`logMealFromTranscript` walks the parsed phrases, looks each one up, and calls
`computeItemCalories`. An unknown food becomes an unknown entry with the reason
`unknown-food`. A dimension mismatch becomes an unknown entry with the reason
`unit-mismatch`; every other error is thrown on, so a real fault is never hidden
as a food note.

`runCalorieEpic` runs the transcript list in order, flattens the items and the
unknown entries, and calls `buildDailyReport`. The total is one pass of
`sumScaled` over the scaled item values, so order cannot change the answer.

### Export

`renderFoodLogMarkdown` writes the date heading, the items with two decimal
places from `formatScaled`, the unresolved items with their reasons, the daily
total, and a closing line that states the thousandth rule. `renderFoodLogJson`
returns the report through `renderStableJson`. `buildFoodLogFilePaths` names the
two files for the report date, such as `food-log-2026-12-28.md` and
`food-log-2026-12-28.json`, under the `food-logs` folder of the data root.

## Function inventory

### `src/meals/exact-arithmetic.js`

- `roundHalfUpDivide` divides two whole numbers with half up rounding and fails
  with `arithmetic.divide-by-zero`. Callers: `multiplyScaled`, `divideScaled`,
  `convertAmount`, `describeConversion`, and the arithmetic test.
- `toScaled` turns a number or a numeric string into thousandths. Callers:
  `parseQuantity`, `normaliseMealTranscript`, `mapFoodEntry`, and the arithmetic
  test.
- `fromScaled` and `formatScaled` turn thousandths back into a number or a two
  place string. Callers: `buildDailyReport` and `renderFoodLogMarkdown`.
- `addScaled`, `sumScaled`, `subtractScaled`, `multiplyScaled`, and
  `divideScaled` are the scaled operators. Callers: `computeItemCalories`,
  `buildDailyReport`, and the arithmetic test.

### `src/meals/unit-conversion.js`

- `describeUnit` returns the row for one unit and fails with
  `units.unknown-unit`. Callers: `convertAmount`, `describeConversion`, and the
  arithmetic test.
- `resolveUnitWord` maps a spoken word to a unit name or null. Callers:
  `normaliseMealTranscript` and the arithmetic test.
- `convertAmount` converts a scaled amount between two units of one dimension.
  Callers: `computeItemCalories` and the arithmetic test.
- `describeConversion` reports the factor between two units for display.
  Callers: the arithmetic test.

### `src/meals/meal-tokens.js`

- `splitMealPhrases` splits a transcript on the separators. Callers:
  `normaliseMealTranscript` and the token test.
- `singulariseWord` strips a plural ending. Callers: `normaliseMealTranscript`
  and the token test.
- `parseQuantity` reads the leading quantity and reports the amount and the
  number of tokens it used. Callers: `normaliseMealTranscript`, the token test,
  and the arithmetic test.
- `normaliseMealTranscript` returns the phrases, the search tokens, and the
  skipped phrases. Callers: `logMealFromTranscript` and the token test.

### `src/meals/nutrition-cache.js`

- `createNutritionCache` returns the small timed store with `get`, `set`, `has`,
  `remove`, `clear`, `size`, and the lifetime. Callers: `createNutritionSource`,
  the cache test, and the caching test.

### `src/meals/nutrition-table.js`

- `localNutritionTable` holds the twelve bundled rows.
- `findLocalNutritionEntry` finds one row by token. Callers: the cache test and
  any later screen that shows the bundled list.

### `src/meals/nutrition-source.js`

- `normaliseFoodToken` lower cases a token, replaces other characters with
  hyphens, and fails with `nutrition.token-invalid` on an empty result. Callers:
  `mapFoodEntry`, `createNutritionSource`, and the caching test.
- `mapFoodEntry` checks a food row and scales its value. It fails with
  `nutrition.entry-invalid`, `nutrition.entry-unit-missing`, or
  `nutrition.entry-kcal-missing`. Callers: `createNutritionSource` and the
  caching test.
- `createNutritionSource` returns the lookup object with `lookup`, `lookupMany`,
  `getStatistics`, and `clearCache`. Callers:
  `createBundledNutritionSource`, the meal pipeline test, and the caching test.
- `createBundledNutritionSource` builds the same object over the bundled table.
  Callers: the demo script, the meal pipeline test, and the caching test.

### `src/meals/intake-totals.js`

- `computeItemCalories` returns the amount in the row unit and the scaled
  kilocalories. Callers: `logMealFromTranscript` and the totals test.
- `buildDailyReport` returns the dated report with scaled and decimal values.
  Callers: `runCalorieEpic` and the totals test.

### `src/meals/food-log-export.js`

- `renderFoodLogMarkdown` renders the report as Markdown. Callers:
  `writeFoodLogExport` and the food log end to end test.
- `renderFoodLogJson` renders the report as stable JSON. Callers:
  `writeFoodLogExport` and the food log end to end test.
- `buildFoodLogFilePaths` returns the folder and the two dated paths. Callers:
  `writeFoodLogExport` and the food log end to end test.
- `writeFoodLogExport` writes both files through the given writer and returns
  the paths and byte lengths. Callers: `runCalorieEpic` and the food log end to
  end test.

### `src/meals/meal-pipeline.js`

- `logMealFromTranscript` checks the flag and the source, logs one transcript,
  and returns the items and the unknown entries. Callers: `runCalorieEpic`, the
  meal pipeline test, and the demo script through the driver.
- `runCalorieEpic` checks the flag and the source, logs every transcript, builds
  the day report, and writes the export when a writer is given. Callers: the
  meal pipeline test, the food log end to end test, and the demo script.

## Cross file interactions

1. `runCalorieEpic` checks the flag through `requireFeature`, checks the source
   through its own guard, then calls `logMealFromTranscript` for each
   transcript.
2. `logMealFromTranscript` calls `normaliseMealTranscript`, which calls
   `parseQuantity`, `resolveUnitWord`, and `singulariseWord`.
3. Each parsed food token goes to `source.lookup`. The source reads
   `createNutritionCache`, then the remote function, then the local table, and
   `mapFoodEntry` turns the row into scaled values through `toScaled`.
4. `computeItemCalories` calls `convertAmount`, which reads the unit table and
   calls `roundHalfUpDivide`, then calls `multiplyScaled`.
5. `buildDailyReport` calls `sumScaled` and `fromScaled` and returns the report.
6. `writeFoodLogExport` calls `resolveExportFolder`, renders both files, and
   writes them through the same writer object the record export uses.

A single item that reaches the export carries its scaled value, its decimal
value, and the name of the rung that answered, so a wrong number can be traced
to one step.

## File inventory

| Path | Holds |
| --- | --- |
| `src/meals/exact-arithmetic.js` | Thousandth scale, half up divide, sums |
| `src/meals/unit-conversion.js` | Unit table, alias table, convert, describe |
| `src/meals/meal-tokens.js` | Phrase split, quantity parse, singularise |
| `src/meals/nutrition-cache.js` | Timed token store |
| `src/meals/nutrition-table.js` | Twelve bundled food rows |
| `src/meals/nutrition-source.js` | Token check, entry check, source ladder |
| `src/meals/intake-totals.js` | Item calories and the day report |
| `src/meals/food-log-export.js` | Markdown, JSON, paths, write |
| `src/meals/meal-pipeline.js` | Flag gate, meal log, day driver |
| `scripts/demo-food-log.js` | Two spoken meals to a written food log |

## Test layers and what each one protects

The suite runs with `node --test` and holds 233 tests over 37 files. The three
layers answer different questions, and each layer guards a distinct kind of
mistake a user would meet.

### Unit tests

The twenty seven files under `tests/unit/` cover settings, ingest, the adapter,
the local speech engine, the window plan, the seam dedupe, the content digest,
the redaction step, the browser vault, the vault view, the worker client, the
worker pipeline, filler removal, grammar heuristics, titling, the record
builder, the record exports, the arithmetic, the meal tokens, the cache, the
intake totals, the icon build, the capture view, the writing rules, and the
view models. They run in about two seconds and name the exact function that
broke.

- A slip in the arithmetic rules shows up as one thousandth in one item, and
  after a day of items it shows as a wrong total in the log a person reads. The
  half up test pins the tie, so a change of rounding cannot pass unseen.
- A slip in the token rules shows up as a missing or a doubled food. A parser
  that stops splitting on `and` turns `two eggs and one cup of milk` into one
  item, and the milk never reaches the total. A parser that drops the fraction
  rule logs `half a cup of milk` as a whole cup and doubles the milk.
- A slip in the cache rules shows up as a stale value. Without the lifetime
  check, a corrected food value never reaches the log until the process
  restarts.
- A slip in the conversion rules shows up as a large error rather than a small
  one. Without the dimension check, a gram amount applied to a pound row lands
  about 453 times too high, and without the factor step a cup applied to a
  millilitre row lands 240 times off.
- A slip in the settings merge shows up as a broken run far from the mistake,
  because a bad override reaches a caller that expected a frozen object.
- A slip in the record export shows up as a wrong word in a shared file, such as
  `1 channels`, which is why the export test reads the exact fact lines.
- A slip in the capture view shows up as a clip that the ingest step cannot read
  or as a sentence that blames the wrong thing. The test encodes a recording
  and reads it back through the ingest header parser, so the wave bytes that the
  page writes and the header that the server reads stay in step. The same file
  reads the engine labels and the finished sentence for the local engine, the
  scripted fallback, and an unknown engine, and the readiness sentence before a
  note starts for the ready, sample, and unavailable states, so a sample
  transcript never reads as real speech.
- A slip in the local speech engine shows up as a wrong word, a wrong
  confidence, or a note that waits on a runtime that never answers. The test
  feeds a word list in the runtime shape, checks the words, the timestamps, and
  the confidences that come out, checks the runtime presence check on the path
  and with a missing command, and covers the missing model file, the stopped
  runtime, and the engine choice with a stand in runner and a stand in registry.

### Integration tests

The eight files under `tests/integration/` join modules with a fake remote, a
scripted engine, a stand in speech runtime, and a stand in writer, so no network
call is made, and the tests that touch a data root hold their files in a
temporary folder that they remove.

- The meal pipeline test guards the flag gate. Without it, a half built epic
  would run in every build while the nutrition table is still short. The same
  file guards the source check, so a caller that forgets a source fails with
  `nutrition.source-missing` instead of a type error deep in the loop, and it
  shows that one cache serves every meal of a run, so a repeated food does not
  pay for a second lookup.
- The caching and fallback test guards the order of the ladder. A source that
  tried the remote before the cache would make a network call per item, and a
  kitchen with no signal would lose the whole log. A source that cached a
  malformed reply would serve a wrong row until the lifetime ran out, so the
  test sends a broken entry first and checks the local row answers next.
- The offload pipeline test guards the stage order, so a step that returns early
  leaves a record with no title or no finding list.
- The preview server test guards the page routes, the download routes, the
  audio route, the check-in route, and the capture route. It sends a path that
  climbs out of the source folder, a check-in with a bad date, a capture that
  carries no sound, and a recording too short to keep, and checks that each
  answer carries the status that the page expects. It also reads the engine
  presence flags on the entries payload before and after the model file
  appears, so the page sentence sees the same state on each load.
- The capture boundary test guards a capture that stops before the note is
  finished and a capture that lands on a taken name. A transcript below the
  confidence threshold or a recording shorter than the shortest note keeps the
  clip in the recordings folder and writes no record, so the sound of a note is
  never lost. Two captures in the same millisecond keep two clips and two
  records, a folder with every name taken reports the failure and writes
  nothing, and a capture with no model weights finishes through the scripted
  engine while a capture with weights finishes through a stand in speech
  runtime. The preview server test adds two captures on a frozen clock, so the
  entry list and the kept file name stay in step.
- The worker stack test guards the page relay, the loopback worker, and the
  windowed note together. It sends one whole note, a long note in windows, and
  a repeated window, checks the rebuilt sound against the digest of the
  manifest, a refused manifest that writes nothing, a kept clip on a stopped
  step, the redaction and seam counts, and a closed worker that answers in one
  plain sentence while the page stays open. It also sends a note through the
  local speech runtime while its weights sit in place, keeps the scripted
  engine when the weights are absent, and checks that a failed or unclear local
  window stops the note, removes the scratch folder, and keeps the recording.
  The same file compares the engine presence flags on the worker health path
  with the engine presence flags on the entries payload, and checks that the
  flags follow the model file as it appears and leaves.
- The vault retry test guards the waiting clip: a clip that the worker did not
  answer for keeps its bytes and its reason, the retry sends the same digest
  and the same job id, the retry turns the clip into a record, and the clip
  stays in the vault until a delete arrives. A clip whose local runtime fails
  also stays in the vault, takes the same kept recording once the weights
  leave, and lands on the retry.

### End to end tests

The two files under `tests/e2e/` write real files into a temporary data root and
read them back from disk.

- The food log test writes both files, reads them back, and compares the bytes
  against the returned lengths. A missing folder call would fail on a fresh
  machine, and a JSON file whose key order moved would break a diff or a later
  import. The second test logs the same day twice and checks the same bytes come
  out.
- The offload test drives a real WAV file, a scripted engine, and the writer, so
  the link between the modules is checked against a file system rather than
  against a stand in object.

A passing suite of all three layers leaves the speech model itself untested by
design. The engine contract keeps that step behind a fixed boundary of three
members, and the capture path and the speech worker pick the local speech
engine while its model file sits in the ignored `models` folder. The tests
drive that engine through a stand in runtime that writes the same word list
shape, so the argument list, the file read, the word confidences, and the
fallback are covered while the model weights stay out of the tracked tree.

### Running the suite

    npm run test:unit
    npm run test:integration
    npm run test:e2e
    npm test

## Manual verification

`docs/manual-verification.md` holds the step list. The short form is:

1. Run `npm run demo:food-log` and read the printed item list and total.
2. Open `var/food-logs/food-log-2026-12-28.md` and the JSON beside it.
3. Add `half a cup of milk` to the first spoken line, run again, and check a
   second milk entry appears at 76.8 kilocalories from the cache.
4. Add an unknown food and a mismatched unit in turn, and check each lands in
   the unresolved list with its reason while the total holds still.
5. Run `npm run test:unit`, `npm run test:integration`, and `npm run test:e2e`.

## Consequences

Every kilocalorie value is held to one thousandth, so a value smaller than half
a thousandth rounds away. That limit is stated on the export itself, so a reader
knows the precision of the total. The bundled table holds twelve common foods,
so an unusual food lands in the unresolved list with the reason `unknown-food`
rather than a guessed number; that list is the natural place to add rows. The
remote source is a plain object with one `lookup` member, so a later decision
can add one without touching the pipeline. Flipping `calorieEpic` to `true` in
`src/settings/config.js` is the release switch for the epic.

One limit comes from the order of the two steps. The phrase split reads a spoken
`and` as a separator between two items, so a mixed number such as `one and a
half cups` reaches the quantity step as `one` and as `half cups`. The first part
holds no food word and is skipped, and the second part logs half a cup. A
speaker gives a fraction as `half a cup` and a mixed number as a decimal such as
`1.5 cups`, and both forms read true. The manual steps state this limit beside
the check that shows it.
