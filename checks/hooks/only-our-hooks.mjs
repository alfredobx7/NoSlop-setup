import { accessSync, chmodSync, constants, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { hookText } from './hook-text.mjs';

const NAME = 'pre-push';
export const OUR_PRE_PUSH = hookText(NAME, 'checks/hooks/git-hook.mjs');

const settingsWith = (folder) => ({
  GIT_CONFIG_COUNT: '2',
  GIT_CONFIG_KEY_0: 'core.fsmonitor',
  GIT_CONFIG_VALUE_0: 'false',
  GIT_CONFIG_KEY_1: 'core.hooksPath',
  GIT_CONFIG_VALUE_1: folder,
});

function demandOnlyOurPrePush(folder) {
  const path = join(folder, NAME);
  accessSync(path, constants.X_OK);
  if (!isAbsolute(folder) || readdirSync(folder).length !== 1 || readFileSync(path, 'utf8') !== OUR_PRE_PUSH) {
    throw new Error(`Git is not started: ${folder} must hold only our own ${NAME} hook. Run the gatekeeper again.`);
  }
}

export function makeOnlyOurHooks(folder) {
  mkdirSync(folder);
  writeFileSync(join(folder, NAME), OUR_PRE_PUSH);
  chmodSync(join(folder, NAME), 0o755);
  return settingsWith(folder);
}

export function onlyOurHooksIn(environment) {
  const folder = environment.GIT_CONFIG_VALUE_1;
  const settings = settingsWith(folder);
  if (Object.entries(settings).some(([name, value]) => environment[name] !== value)) {
    return null;
  }
  demandOnlyOurPrePush(folder);
  return settings;
}
