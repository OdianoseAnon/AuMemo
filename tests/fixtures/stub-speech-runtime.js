import { writeFileSync } from 'node:fs';
import { buildRuntimeTranscript } from './speech-fixtures.js';

// A stand in speech runtime for the integration tests. It reads the same model
// and output flags that the local engine passes to a real runtime and writes
// one word list at the output path, so a test runs the engine, the process
// call, and the file read without a speech model on the machine.

const args = process.argv.slice(2);
const outputIndex = args.indexOf('--output-file');
const modelIndex = args.indexOf('--model');
const outputPrefix = outputIndex >= 0 ? args[outputIndex + 1] : undefined;

if (modelIndex < 0 || outputPrefix === undefined) {
  process.stderr.write('The stand in runtime needs a model file and an output file.\n');
  process.exit(2);
}

writeFileSync(`${outputPrefix}.json`, JSON.stringify(buildRuntimeTranscript()));
