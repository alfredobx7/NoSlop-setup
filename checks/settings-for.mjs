import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { settingsWithPersonal } from './personal-settings.mjs';
import { readSettings, SETTINGS_FILE } from './settings.mjs';

function settingsInFolder(folder) {
  const path = join(folder, SETTINGS_FILE);
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

function settingsNow(repository) {
  const staged = repository.tree ? repository.read(repository.tree, SETTINGS_FILE) : null;
  return staged ?? settingsInFolder(repository.folder);
}

export const projectSettingsNow = (repository) => readSettings(settingsNow(repository));

export const settingsFor = (repository, mode) =>
  settingsWithPersonal(repository, mode === 'full' ? repository.read('HEAD', SETTINGS_FILE) : settingsNow(repository));

export function settingsAt(repository, revision) {
  const text = repository.read(revision, SETTINGS_FILE);
  return text === null ? null : readSettings(text);
}
