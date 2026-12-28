# Decision 0004: The Build Architecture

- Status: accepted
- Date: 2026-12-27

## Context

Both chains of AuMemo run on the machine that captured the audio. Decision 0002
records the memo chain, decision 0003 records the food log chain, and neither
chain sends a byte to a network by default.

Most steps of the work run as a tight loop over a block of data. Reading the
header of an audio file walks the chunk list once. Cleaning a transcript walks
the word list once. Raising a grammar note walks the word list again. Ranking
the words of a note walks a small table once. Converting a unit multiplies two
whole numbers. Looking up a food reads one row of a table. A day report adds a
list of items. Each loop is bursty: it runs for a few milliseconds and then the
machine rests until the next note or the next meal.

On a phone the cost of that burst sets the price of the whole feature. A step
that allocates for each word, or a block of bytes copied three times before a
rule reads it, turns a short burst into a long one and drains the battery over a
day of notes. A step that finishes in one pass over compact memory keeps the
burst short, keeps the energy low, and makes the timing of each step easy to
state and easy to test.

## Layer split

Three layers hold the product, and each layer carries the work it does best.

### The core engine

The core engine holds every rule about content: reading an audio header,
cleaning a transcript, matching a filler phrase, raising a grammar note, ranking
a word for a title, building a record, indexing records for a later search,
parsing a meal phrase, converting a unit, and adding a day of intake. The engine
is written in Rust. Rust keeps memory safe without a garbage collector, so a
step holds a flat memory shape and the moment it releases memory is plain to
read. The package name is `aumemo-core`.

The engine holds no platform call. It never opens a microphone, draws a pixel,
or asks for a permission. It reads bytes, text, and settings, and it returns a
record, a report, or a list.

### The platform shells

A platform shell holds the work that belongs to the system it runs on:
capturing audio from the microphone, writing the captured file, drawing the
screen, handling a permission request, exporting a file to a place the person
chooses, and marking a habit check-in on the timeline. A shell holds no text
rule, no unit factor, no threshold, and no arithmetic rule. Those rules live in
the engine, and the shell asks the engine for the result.

### The configuration layer

Every threshold, every filler phrase, every unit factor, every score weight,
every path, and every schema version lives in one configuration layer. The
engine reads the values from there, and a shell reads the values from there. A
change to a threshold touches one line, and a record written by one layer opens
with the schema version that the other layer reads.

The rule that keeps the layers apart is short. The engine calls no platform
interface, and a shell holds no rule that the engine also needs.

## Interface and power discipline

The bridge between a shell and the engine follows four rules.

- One call carries one unit of work. A shell hands over a whole audio file and
  takes back a whole record. It hands over a whole day of transcripts and takes
  back a whole report. A call for each word or for each food item would spend
  more time on the crossing than on the work inside it.
- A buffer crosses the bridge once. The shell copies the audio bytes into one
  block and the engine reads that block in place. A step does not hand a slice
  of the block back and forth, because the copy costs less than the calling
  overhead it was meant to save.
- Work runs in batches. An import of many records, or a day of many meals, is
  worked in batches, and the shell yields the thread between batches, so the
  screen stays responsive while a long job runs.
- The calorie epic sits behind a feature flag. The flag defaults to off, and
  both entry points of the epic check it before any other line, so a build can
  ship the note chain while the nutrition table is still short. Decision 0003
  records the gate and the flag name.

A shell that breaks one of these rules shows up as a battery report or a frozen
screen rather than a wrong value, so the rules belong in review as much as in
the code.

## Build and repository layout

The engine lives in its own folder with its own build file, and each shell lives
in its own folder with the build file of its platform. A change to a rule about
content lands in the engine folder. A change to a screen lands in a shell
folder. A change to a threshold, a factor, or a schema version lands in the
configuration layer and reaches both.

The tracked tree holds the source of all three layers, the tests for each chain,
and the documents that record a decision. Four kinds of file stay outside
version control, and `.gitignore` lists each of them: the local model weights,
the working notes kept for a session, the log files, and the local data root
that the demo scripts write. A recording captured by hand for a check stays in
that local data root as well.

The test harness runs each chain from its own entry point, and it holds the
shapes that cross the bridge. A shape that changes touches the configuration
layer, the engine, and the shell in one change, and the harness names the shape
that moved.

## Consequences

The engine and the shells build on their own, so a new shell starts with the
rules already written. The cost is a toolchain for the engine beside the
toolchain of each shell, and a bridge that needs a test of its own.

The two chains run today as plain modules under `src/`. Each module takes plain
data in and returns plain data out, and no module in `src/` calls a platform
interface. Those shapes are the contract that `aumemo-core` takes over: the
record, the transcript, the report, and the settings keep their names and their
fields, so a module moves to the engine one issue at a time while the test
harness holds the behaviour on both sides of the move. The calorie epic moves
whole, because the flag already sits on its two entry points.

The preview page in `src/ui/` stands where the shell will stand until the first
shell exists, and Decision 0005 records the rules that page follows.
