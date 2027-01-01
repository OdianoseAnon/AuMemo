import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { verifyLocalSpeechRuntime } from '../src/audio/local-speech-verification.js';
import { loadSettings } from '../src/settings/config.js';

// The runtime check reads the configured speech runtime, model file, and word
// list shape. The first argument names an audio clip to probe, the second sets
// the data root, and the third sets the model folder, so a check can run
// against a temporary folder without touching a person's own records.

export function settingsForVerification(argv = []) {
  const overrides = {};
  if (argv[1]) overrides.dataRoot = argv[1];
  if (argv[2]) overrides.modelRoot = argv[2];
  return loadSettings(overrides);
}

export async function runVerificationCommand({
  argv = process.argv.slice(2),
  settings = settingsForVerification(argv),
  runner,
  runtimeExists,
} = {}) {
  const audioPath = argv[0] || null;
  try {
    const result = await verifyLocalSpeechRuntime({ settings, audioPath, runner, runtimeExists });
    return { exitCode: 0, output: result };
  } catch (error) {
    return {
      exitCode: 1,
      output: {
        ok: false,
        code: typeof error?.code === 'string' ? error.code : 'verification.failed',
        sentence: typeof error?.message === 'string'
          ? error.message
          : 'The local speech runtime check could not finish.',
      },
    };
  }
}

async function main() {
  const answer = await runVerificationCommand();
  process.stdout.write(`${JSON.stringify(answer.output, null, 2)}\n`);
  process.exitCode = answer.exitCode;
}

const entryPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : '';
if (import.meta.url === entryPath) await main();
