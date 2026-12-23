import { join } from 'node:path';
import { asObject, parseJsonWithComments } from '../text-files.mjs';
import { hooksInFile, hooksInMap, readHookFile } from './configured-hooks.mjs';

export function readCursor(project) {
  const files = [project.pathOf('.cursor', 'hooks.json'), join(project.home, '.cursor', 'hooks.json')].map((path) =>
    readHookFile(project, path),
  );
  return { files, hooks: files.flatMap((file) => hooksInFile(file, null, true)), unknown: [] };
}

export function readGemini(project) {
  const files = [project.pathOf('.gemini', 'settings.json'), join(project.home, '.gemini', 'settings.json')].map(
    (path) => readHookFile(project, path, parseJsonWithComments),
  );
  const choice = files.find(({ value }) => typeof asObject(value.hooksConfig).enabled === 'boolean');
  const stopped =
    choice?.value.hooksConfig.enabled === false ? `"hooksConfig" turns hooks off in ${choice.source}` : null;
  return {
    files,
    hooks: files.flatMap(({ source, value }) => hooksInMap(value.hooks, { source, stopped })),
    unknown: [],
  };
}
