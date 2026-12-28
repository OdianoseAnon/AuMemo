import { loadSettings } from '../src/settings/config.js';
import { startUiServer } from '../src/ui/ui-server.js';

const dataRoot = process.argv[2];
const settings = loadSettings(dataRoot ? { dataRoot } : {});
const started = await startUiServer({ settings });

process.stdout.write(`The preview page reads its notes from ${settings.dataRoot}.\n`);
process.stdout.write(`Open ${started.url} in a browser.\n`);
process.stdout.write('Press Control and C to stop the server.\n');
