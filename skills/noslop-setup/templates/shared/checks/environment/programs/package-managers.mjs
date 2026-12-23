import { existsSync } from 'node:fs';
import { asObject } from '../text-files.mjs';

export const LOCK_FILES = {
  'pnpm-lock.yaml': 'pnpm',
  'package-lock.json': 'npm',
  'npm-shrinkwrap.json': 'npm',
  'yarn.lock': 'yarn',
  'bun.lock': 'bun',
  'bun.lockb': 'bun',
  'uv.lock': 'uv',
  'poetry.lock': 'Poetry',
  'Pipfile.lock': 'Pipenv',
  'pdm.lock': 'PDM',
  'pylock.toml': 'Python installers',
};
export const NODE_MANAGERS = ['pnpm', 'npm', 'yarn', 'bun'];
const WANTED = /^([a-z]+)@([^+]+)/;

export function wantedManager(project) {
  const { packageManager } = asObject(project.readObject('package.json'));
  const [, name, version] = WANTED.exec(packageManager ?? '') ?? [];
  return packageManager ? { text: String(packageManager), name, version } : null;
}

function wantedName(project) {
  try {
    return wantedManager(project)?.name;
  } catch {
    return undefined;
  }
}

export function nodeManagers(project) {
  const locked = Object.keys(LOCK_FILES).filter((file) => existsSync(project.pathOf(file)));
  const names = [wantedName(project), ...locked.map((file) => LOCK_FILES[file])];
  return NODE_MANAGERS.filter((name) => names.includes(name));
}
