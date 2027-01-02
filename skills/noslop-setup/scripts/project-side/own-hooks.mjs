import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ownHookNames, ownHooksFolder } from '../../templates/shared/checks/hooks/own-git-hooks.mjs';
import { SETTINGS_FILE } from '../../templates/shared/checks/settings.mjs';

const hasSettings = (project) => existsSync(join(project.folder, SETTINGS_FILE));

export const folderOfOwnHooks = (project) => (hasSettings(project) ? ownHooksFolder(project) : null);
export const hasOwnHooks = (project) => hasSettings(project) && ownHookNames(project).length > 0;
