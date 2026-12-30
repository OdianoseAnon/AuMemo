# Decision 0001: Repository Layout, Writing Rules, and Branch Workflow

- Status: accepted
- Date: 2026-12-27

## Context

AuMemo begins in an empty folder. The first commit sets the shape of the
repository and the habits that later work follows, and those choices cost little
now and a great deal later. This record states them once so that every issue can
point here instead of repeating them.

## Repository layout

The tracked tree holds what the project ships and what a reader needs. The list
below follows the tree as it stands.

    AuMemo/
      README.md
      package.json
      package-lock.json
      playwright.config.js
      .gitignore
      assets/
        aumemo-icon.svg
      docs/
        coding-standards.md
        manual-verification.md
        decisions/
          0001-repo-and-sanitization.md
          0002-offload-architecture.md
          0003-calorie-epic-and-testing.md
          0004-build-architecture.md
          0005-interface-and-preview.md
          0006-vault-and-ephemeral-worker.md
      scripts/
        build-icon.js
        demo-offload.js
        demo-food-log.js
        serve-stack.js
        serve-ui.js
        serve-worker.js
      src/
        audio/
        meals/
        pipeline/
        records/
        settings/
        shared/
        stack/
        text/
        ui/
        worker/
      tests/
        e2e/
        fixtures/
        integration/
        unit/

The `assets` folder holds the one source image that every icon is generated
from, and it holds the use case diagrams and any sample recording kept for
manual checks. The generated icon lands in the ignored data root, so the source
image stays the only copy in the tree.

Two kinds of file never enter the tracked tree. Local model weights are large
binaries that a fresh clone does not need, and prompt artifacts are working
notes for one session.

## Writing rules

Every tracked text follows the same rules. That covers this record, the README,
commit messages, code comments, issue titles and bodies, and every use case
diagram.

- Each sentence is complete and carries one idea. A bullet may stand alone as a
  sentence when its meaning is clear from the bullet above it.
- A noun takes one plain descriptive word at most. Words of praise stacked in a
  row are cut at review time, because they tell a reader nothing that can be
  checked.
- A name describes one thing. Words are not glued together into a label to save
  space, and a hyphen joins parts only inside a file name or a branch name.
- Prose carries no underscores and no brackets. Where a bracket pair would
  hold a side remark, the sentence is rewritten or split in two.
- The tracked text speaks about AuMemo and about the people who use it and build
  it. It does not describe how a document was drafted, and no outside software
  is named as the author of a file.
- A diagram follows the same rules as prose. Actor and use case labels are full
  phrases in plain words, with no shorthand and no bracket notation.

The rules reach issue titles and issue bodies too, so the issue list reads like
the rest of the repository.

## Branch workflow

`main` holds the state that is known to work, and nobody commits to it directly
after the first commit.

- Each issue gets one branch, named for the issue, for example
  `issue/1-record-export`. A branch with no issue behind it is renamed before
  the first push.
- A commit subject is a complete sentence in the imperative present, for example
  "Add the record export screen". The subject names the change, and the body,
  when it exists, says why the change was needed.
- Work moves through a pull request even when the author merges it alone. The
  pull request body names the issue it closes, and the merge waits for the test
  harness to pass.
- A branch is deleted once it lands, so the history stays readable and each
  merge carries one issue.

## Why prompt artifacts stay ignored

The `agentnotes` folder holds the prompt that opened the work and the notes that
followed it. Those files are inputs to a session, not part of the product.

- They quote wording that breaks the writing rules above, so tracking them would
  put text in the tree that the rest of the tree may not hold.
- They change with every session and mean nothing to a later reader of the code.
- They can hold paths and names that belong to one machine and say nothing about
  AuMemo.

Ignoring them before the first commit is the part that matters. A file removed
in a later commit still lives in the history, so the only clean way to keep
working notes out of the repository is to never add them. The same reasoning
covers log files, the local editor folder, and local model weights, and all of
them appear in `.gitignore` before anything is staged.

## Consequences

A new contributor reads three files and knows how to write and where to commit.
Issue text, code comments, and diagrams are reviewed against one short list of
rules. The cost is that a sentence is rewritten more often than it would be
otherwise. The gain is a repository that a reader can follow without knowing how
it was produced.
