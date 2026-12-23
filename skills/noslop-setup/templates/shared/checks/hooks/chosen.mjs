import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SETTINGS_FILE, SettingsError } from '../settings.mjs';
import { settingsFor } from '../settings-for.mjs';

export const CLAUDE_FILES = ['.claude/settings.json', '.claude/settings.local.json'];
export const CODEX_FILES = ['.codex/hooks.json'];

export const isChosen = (repository, name) => settingsFor(repository, 'fast').hooks.includes(name);

const startsOurHook = (path) => existsSync(path) && readFileSync(path, 'utf8').includes('claude-hook.mjs');

export function isAgentHookOn(repository, name, files = [...CLAUDE_FILES, ...CODEX_FILES]) {
  if (
    !existsSync(join(repository.folder, SETTINGS_FILE)) ||
    !files.some((file) => startsOurHook(join(repository.folder, file)))
  ) {
    return false;
  }
  try {
    return isChosen(repository, name);
  } catch (error) {
    if (error instanceof SettingsError) {
      return true;
    }
    throw error;
  }
}
