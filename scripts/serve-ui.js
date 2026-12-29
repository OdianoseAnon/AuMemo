import { loadSettings } from '../src/settings/config.js';
import { startUiServer } from '../src/ui/ui-server.js';

// The first argument sets the data root and the second sets the port, so the
// browser checks can start one server per viewport beside each other. A run
// without a second argument uses the port that the settings hold. The third
// argument sets the model folder, so a browser check reads an empty folder
// under its own data root and never picks up a speech model by accident.

const dataRoot = process.argv[2];
const port = Number(process.argv[3]);
const modelRoot = process.argv[4];
const settings = loadSettings({
  ...(dataRoot ? { dataRoot } : {}),
  ...(modelRoot ? { modelRoot } : {}),
  ...(Number.isInteger(port) && port > 0 ? { ui: { port } } : {}),
});
const started = await startUiServer({ settings });

process.stdout.write(`The preview page reads its notes from ${settings.dataRoot}.\n`);
process.stdout.write(`Open ${started.url} in a browser.\n`);
process.stdout.write('Press Control and C to stop the server.\n');
