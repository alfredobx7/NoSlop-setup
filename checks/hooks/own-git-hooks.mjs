import '../installed-programs.mjs';
import { spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { asTheUserHadIt } from '../installed-programs.mjs';
import { projectSettingsNow } from '../settings-for.mjs';
import { onlyOurHooksIn } from './only-our-hooks.mjs';
import { Stop } from './stop.mjs';

const CLIENT_HOOK =
  /^(applypatch-msg|pre-applypatch|post-applypatch|pre-commit|pre-merge-commit|prepare-commit-msg|commit-msg|post-commit|pre-rebase|post-checkout|post-merge|pre-push|post-rewrite|pre-auto-gc)$/;

export const ownHooksFolder = (repository) => {
  const { ownHooks } = projectSettingsNow(repository);
  return ownHooks ? join(repository.folder, ownHooks) : null;
};

export function ownHookNames(repository) {
  const folder = ownHooksFolder(repository);
  return folder && existsSync(folder) ? readdirSync(folder).filter((name) => CLIENT_HOOK.test(name)) : [];
}

function canRun(path) {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function runOwnHook(repository, name, args, input) {
  if (!ownHookNames(repository).includes(name)) {
    return;
  }
  const path = join(ownHooksFolder(repository), name);
  if (onlyOurHooksIn(process.env)) {
    throw new Stop(`The gatekeeper never runs the project's own hook ${path}. Let a person push this commit.`);
  }
  if (!canRun(path)) {
    throw new Stop(`The project's own hook ${path} may not be run as a program. Run: chmod +x "${path}"`);
  }
  const script = path.replaceAll('\\', '/');
  const { status, error } = spawnSync('sh', ['-c', '"$0" "$@"', script, ...args], {
    stdio: [input === null ? 'inherit' : 'pipe', 'inherit', 'inherit'],
    input: input ?? undefined,
    env: asTheUserHadIt(process.env),
  });
  if (error || status !== 0) {
    throw new Stop(`Stopped by the project's own hook: ${path}${error ? ` (${error.message})` : ''}`);
  }
}
