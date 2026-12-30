import { loadSettings } from '../src/settings/config.js';
import { startServiceStack } from '../src/stack/service-stack.js';

// The preview stack starts the page server and the speech worker beside it. The
// first argument sets the data root, the second sets the page port, and the
// third sets the worker port, so one machine holds any number of stacks.

function positivePort(text) {
  const value = Number(text);
  return Number.isInteger(value) && value > 0 ? value : null;
}

const dataRoot = process.argv[2];
const uiPort = positivePort(process.argv[3]);
const workerPort = positivePort(process.argv[4]);
const overrides = {};
if (dataRoot) overrides.dataRoot = dataRoot;
if (uiPort) overrides.ui = { port: uiPort };
if (workerPort) overrides.worker = { port: workerPort };
const settings = loadSettings(overrides);

const stack = await startServiceStack({ settings });

console.log(`Page address ${stack.uiUrl}`);
console.log(`Worker address ${stack.workerUrl}`);
console.log(`Data root ${settings.dataRoot}`);
console.log('Press Control and C to stop both services.');

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  try {
    await stack.close();
  } finally {
    process.exit(0);
  }
}

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
