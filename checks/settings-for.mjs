import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readSettings, SETTINGS_FILE } from './settings.mjs';

function settingsInFolder(folder) {
  const path = join(folder, SETTINGS_FILE);
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

export const settingsFor = (repository, mode) =>
  readSettings(mode === 'full' ? repository.read('HEAD', SETTINGS_FILE) : settingsInFolder(repository.folder));

export function settingsAt(repository, revision) {
  const text = repository.read(revision, SETTINGS_FILE);
  return text === null ? null : readSettings(text);
}
