# Decision 0006: The Browser Vault and the Ephemeral Speech Worker

- Status: accepted
- Date: 2026-12-29

## Context

The first capture path posted one recording to the page server, and the server
handed the bytes to an adapter in the same process. That path had two weak
spots. A step that stopped halfway left the page with no copy of the sound that
it could send again, and a long note reached one step whole, so a worker that
reads short windows had no place in the chain.

Issues 1 and 4 ask for a device first vault and a worker that holds each note
for one request and then lets it go. This record states the rules that the page,
the worker, and the preview stack follow.

## The browser vault

1. The vault in `src/ui/vault.js` is the source of truth for the sound of a
   note. The page saves the whole wave file before anything leaves the page.
2. The store is IndexedDB when the browser offers it. A browser that cannot open
   the database falls back to its own storage, and a browser that refuses both
   keeps the clip in memory for the visit. The page says in one plain sentence
   when a clip survives only until the page closes.
3. A clip is keyed by the SHA-256 digest of its whole wave bytes, so a repeated
   save lands on the same row. A row holds the recorded time, the status, the
   record id, the kept file name, the last reason, and the attempt count. A list
   summary never carries the sound.
4. A clip stays in the vault until a person presses a delete control, even after
   a record names it. The list band offers a retry and a delete for a waiting
   clip, and a delete for a finished clip.
5. A clip that the worker did not answer for keeps its bytes, its reason, and
   its kept file name across a reload. The retry sends the same bytes under the
   same digest and the same job id.

## The digest and the window plan

1. The digest covers the whole wave file. The page asks the platform digest
   first and falls back to the same arithmetic written in plain JavaScript, so
   both paths answer one hex string for one input.
2. `src/audio/window-plan.js` cuts the note into the windows named by the
   settings. Each window carries a wave header of its own, and every offset sits
   on a frame boundary.
3. The keep range of a window starts where the window before it stopped, so the
   shared sound at a seam belongs to one window alone when the note comes back.
4. The worker rebuilds the whole file from the windows alone and compares its
   digest with the digest of the manifest. A mismatch stops the job before a
   recording or a record is written.

## The ephemeral worker

1. The worker in `src/worker/worker-server.js` listens on the loopback address
   alone and answers a health check on the path that the settings name. The
   answer carries the local engine name, whether the model file is present, and
   whether the speech runtime is present. The check reads both pieces from the
   machine on each call, so no second setting names either one.
2. A job is one folder under the data root that holds one manifest and one file
   per window. The finish call builds the record, writes a small receipt, and
   removes the folder before it answers. A call that fails removes the folder
   too.
3. A repeated finish call reads the receipt and answers with the record id that
   the first call wrote, so a lost answer never writes a second record.
4. The page reaches the worker through the page server. The relay forwards the
   method, the body, and the answer as they are, and a worker that is gone
   answers with one plain sentence and the code that the page reads.
5. `src/ui/worker-client.js` sends one job, one indexed request per window, and
   one finish call. A window that repeats under its own index lands once. A busy
   worker or a dropped connection earns a bounded number of tries with a pause
   that doubles each time, and a refused manifest earns none. The page asks the
   worker to remove the job folder as soon as a note stops.
6. The page reports every step in one plain sentence from
   `src/ui/capture-view.js`, which covers the vault save, the window progress,
   the retry, the kept clip, and the purge.

## The words of a note

1. Each window is transcribed on its own. The overlap holds a few words per
   second of speech, so `src/audio/seam-dedupe.js` measures the words at each
   seam with a token edit distance. A small distance trims the repeated words of
   the later window, and a large distance keeps both windows whole.
2. Fillers leave the words first, then the configured redaction patterns replace
   an address, a phone number, or a long number with a plain phrase. The low
   confidence words, the review flag, and the audio facts stay as they were.
3. New record fields stay additive under schema version 1: the digest, the
   window count, the window size, the overlap, the redaction counts, and the
   seam counts.
4. The worker picks its engine the way the capture route does. The local speech
   engine answers every window while its model file sits in the ignored `models`
   folder, and the scripted worker engine answers otherwise, so a fresh clone
   and a browser check need no weights. A window that the local engine cannot
   read or that falls below the confidence threshold stops the note, the worker
   removes its scratch folder before it answers, and the kept recording stays
   beside the plain error that the page reads. The record keeps the engine name
   in its diagnostics, and the page turns it into a quiet line on the entry and
   a plain sentence after the note lands. The seam rules and the record fields
   stay the same.
5. `scripts/verify-local-speech.js` checks the local speech setup before a
   person records a note. The check reads the runtime path through the same
   lookup as the engine and reports the resolved path and the version line when
   the runtime prints one, the model file path, and the shape of the word list
   that a short probe clip returns through `parseRuntimeJson`. A missing
   runtime, a missing model file, a timeout, or a malformed word list stops the
   check with a named code that the worker also answers. The probe clip and its
   word list live under the ignored data root and leave no file behind, so no
   model weights and no audio belong in the tracked tree. The command
   `npm run verify:speech` runs the check, and a clip path may follow the
   command to probe a recorded note instead of the silent probe clip. A second
   argument sets the data root and a third sets the model folder. The check
   asks the runtime for the full word list and keeps the terminal quiet, so
   the report is the only output.

## The preview stack

1. `scripts/serve-stack.js` starts the page server and the speech worker
   together. The first argument sets the data root, the second sets the page
   port, the third sets the worker port, and the fourth sets the model folder.
2. `src/stack/service-stack.js` waits for the worker health path and the entries
   route before it reports ready, and it closes both services in one step on a
   stop signal or on a failed check.
3. The page payload carries the client settings, the compact diagnostics of each
   entry, the recordings in the folder that no record names, and the same
   engine presence value that the worker health answer carries, so the page
   lists a kept clip that it cannot send again and states which engine will
   answer before a note starts.
4. The browser checks start one stack per viewport. The worker ports start after
   the page ports of every viewport, so one viewport never shares an address
   with the worker of another.

## Consequences

- A note survives a closed worker, a failed request, and a reload of the page,
  and the raw sound leaves the browser only when a person deletes it.
- The worker holds no note once a request finishes, and the only copies left are
  the recording beside the record and the clip in the vault.
- A long note passes the worker in windows, and the words at each seam are
  compared instead of being trusted.
- The preview needs two services, so the preview command and the browser checks
  start a stack rather than one server.
- The kept clip list shows the sound that a stopped step left in the recordings
  folder, and a clip that this browser does not hold waits for another device.
