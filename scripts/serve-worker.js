import { loadSettings } from '../src/settings/config.js';
import { startWorkerServer } from '../src/worker/worker-server.js';

// The worker alone answers the page server beside it. The first argument sets
// the data root and the second sets the worker port, so a person can stop the
// worker, record a note, start the worker again, and press the retry control.

function positivePort(text) {
  const value = Number(text);
  return Number.isInteger(value) && value > 0 ? value : null;
}

const dataRoot = process.argv[2];
const workerPort = positivePort(process.argv[3]);
const overrides = {};
if (dataRoot) overrides.dataRoot = dataRoot;
if (workerPort) overrides.worker = { port: workerPort };
const settings = loadSettings(overrides);

const worker = await startWorkerServer({ settings });
console.log(`Worker address ${worker.url}`);
console.log(`Data root ${settings.dataRoot}`);
console.log('Press Control and C to stop the worker.');

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  try {
    await worker.close();
  } finally {
    process.exit(0);
  }
}

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
