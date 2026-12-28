# Coding Standards

This page carries the rules that every file in AuMemo follows. The writing
rules in `docs/decisions/0001-repo-and-sanitization.md` apply here as well, so
this page covers how code is shaped rather than how a sentence is built. Issue
#5 tracks the work of keeping this page and the code in step, and a rule that
changes lands through that issue.

## Names

- A name describes one thing in plain words, so a reader can tell what it holds
  without opening the file.
- A file name uses lower case words joined by a hyphen.
- A function name is a verb phrase that says what the function does, for example
  `exportRecord` or `readSettings`.
- A name that needs a comment to make sense is renamed instead.

## Functions

- A function does one thing, and its name says that thing.
- A function fits on one screen, which is about forty lines. When it grows past
  that, the parts become functions of their own.
- A function takes three inputs at most. A fourth input means the values belong
  together in a small record that has a name.
- A function returns a value or reports a failure through one path. It does
  not do both at once.

## Comments

- A comment says why the code does something. It does not repeat what the next
  line already says.
- A comment is a complete sentence, and it ends with a full stop.
- A function that other modules call carries a short note that says what it
  reads and what it returns.

## Settings

- One module holds every setting that the code reads.
- No other file holds a path, a port, a threshold, or a weight location as a
  literal value.
- A setting has one name and one place, so a change touches one line.

## Text that a person reads

- A label, a message, and a document title are plain phrases in words that a
  person outside the project can read.
- No shorthand and no abbreviation appears in text that a person reads.

## Icons

Every application in this repository ships an icon that the build generates
from one source image. A browser page carries a favicon for its tab, and a
native build carries an application icon for its window and its launcher. A
contributor regenerates the icon where the build runs, so the source image
stays the only copy in the tree.

## Tests

- Every behaviour that a person depends on has a test whose name states that
  behaviour.
- A test prepares its own data and leaves the machine as it found it.
- The suite runs with one command and needs no network access.
- A test that reads sample audio or sample text takes it from the repository,
  so a fresh clone can run the suite.

## Review

A change is ready when a reader can follow it without asking a question. That
means the names carry the meaning, the functions stay small, the settings stay
in one place, and the tests say what the code promises.
