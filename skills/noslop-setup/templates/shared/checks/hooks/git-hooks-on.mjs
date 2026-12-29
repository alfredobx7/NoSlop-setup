import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { SettingsError } from '../settings.mjs';
import { settingsFor } from '../settings-for.mjs';
import { GIT, hooksIn } from './catalog.mjs';

const HOOK_FILE = 'pre-push';
export const OUR_HOOK = /NoSlop|git-hook\.mjs/;

export function areGitHooksOn(repository) {
  const folder = repository.git('rev-parse', '--path-format=absolute', '--git-path', 'hooks');
  return [join(folder, HOOK_FILE), join(dirname(folder), HOOK_FILE)].some(
    (path) => existsSync(path) && OUR_HOOK.test(readFileSync(path, 'utf8')),
  );
}

function chosenGitHooks(repository) {
  try {
    return hooksIn(settingsFor(repository, 'fast').hooks, GIT);
  } catch (error) {
    if (error instanceof SettingsError) {
      return [];
    }
    throw error;
  }
}

export function warningForGitHooks(repository) {
  const chosen = chosenGitHooks(repository);
  return process.env.CI || chosen.length === 0 || areGitHooksOn(repository)
    ? null
    : `The git hooks of this project are off on this computer: ${chosen.join(', ')}. Ask the user if you may turn them on: node checks/hooks/turn-on.mjs`;
}
