import { loadSettings } from '../src/settings/config.js';
import { startUiServer } from '../src/ui/ui-server.js';

// The first argument sets the data root, the second sets the port, and the
// third sets the worker port that the page server relays to, so a person can
// run the page server alone beside a worker that starts later. The fourth
// argument sets the model folder, so a browser check reads an empty folder
// under its own data root and never picks up a speech model by accident. A run
// without a port argument uses the port that the settings hold.

const dataRoot = process.argv[2];
const port = Number(process.argv[3]);
const workerPort = Number(process.argv[4]);
const modelRoot = process.argv[5];
const settings = loadSettings({
  ...(dataRoot ? { dataRoot } : {}),
  ...(modelRoot ? { modelRoot } : {}),
  ...(Number.isInteger(port) && port > 0 ? { ui: { port } } : {}),
  ...(Number.isInteger(workerPort) && workerPort > 0 ? { worker: { port: workerPort } } : {}),
});
const started = await startUiServer({ settings });

process.stdout.write(`The preview page reads its notes from ${settings.dataRoot}.\n`);
process.stdout.write(`Open ${started.url} in a browser.\n`);
process.stdout.write('Press Control and C to stop the server.\n');
