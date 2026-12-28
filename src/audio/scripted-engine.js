import { AppError } from '../shared/app-error.js';
import { assertEngineContract } from './transcription-adapter.js';

export function createScriptedEngine({ name = 'scripted', formats = ['wav'], scripts = {} } = {}) {
  const engine = {
    name,
    supportsFormat(format) {
      return formats.includes(format);
    },
    async transcribe(clip) {
      const script = scripts[clip.filePath] ?? scripts[clip.id];
      if (!script) {
        throw new AppError('transcription.script-missing', `No script is stored for the clip ${clip.filePath}.`, { clipId: clip.id });
      }
      return { segments: Array.isArray(script) ? script : script.segments };
    },
  };
  assertEngineContract(engine);
  return engine;
}
