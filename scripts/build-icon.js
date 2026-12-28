import { loadSettings } from '../src/settings/config.js';
import { buildFavicon } from '../src/ui/icon-build.js';

const dataRoot = process.argv[2];
const settings = loadSettings(dataRoot ? { dataRoot } : {});
const result = await buildFavicon({ settings });

process.stdout.write(`${JSON.stringify({ sourcePath: result.sourcePath, targetPath: result.targetPath }, null, 2)}\n`);
