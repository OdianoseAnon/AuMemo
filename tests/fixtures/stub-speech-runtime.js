import { writeFileSync } from 'node:fs';
import { buildRuntimeTranscript, buildUnclearTranscript } from './speech-fixtures.js';

// A stand in speech runtime for the integration tests. It reads the same model
// and output flags that the local engine passes to a real runtime and writes
// one word list at the output path, so a test runs the engine, the process
// call, and the file read without a speech model on the machine. Two extra
// flags stand in for a runtime that stops on a later window and for a runtime
// whose words fall under the confidence threshold.

const args = process.argv.slice(2);
const outputIndex = args.indexOf('--output-file');
const modelIndex = args.indexOf('--model');
const fileIndex = args.indexOf('--file');
const outputPrefix = outputIndex >= 0 ? args[outputIndex + 1] : undefined;
const clipPath = fileIndex >= 0 ? String(args[fileIndex + 1] ?? '') : '';

if (args.includes('--version')) {
  process.stdout.write('whisper-cli stand in 1.0.0\n');
  process.exit(0);
}

if (modelIndex < 0 || outputPrefix === undefined) {
  process.stderr.write('The stand in runtime needs a model file and an output file.\n');
  process.exit(2);
}

if (args.includes('--stub-fail-on-second-window') && clipPath.endsWith('window-1.wav')) {
  process.exit(3);
}

if (args.includes('--stub-malformed-json')) {
  writeFileSync(`${outputPrefix}.json`, 'not json');
  process.exit(0);
}

if (args.includes('--stub-invalid-word-list')) {
  writeFileSync(`${outputPrefix}.json`, JSON.stringify({ note: 'no transcription key' }));
  process.exit(0);
}

const document = args.includes('--stub-unclear-words') ? buildUnclearTranscript() : buildRuntimeTranscript();
writeFileSync(`${outputPrefix}.json`, JSON.stringify(document));
