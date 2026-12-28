import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { SETTINGS_FILE } from '../settings.mjs';
import { Stop } from './stop.mjs';

const CONTROL_FILES = new Set([
  SETTINGS_FILE,
  'checks/own-hooks.json',
  'gitleaks.toml',
  '.gitleaksignore',
  'biome.json',
  'biome.jsonc',
  '.biome.json',
  '.biome.jsonc',
  'sgconfig.yml',
  'tsconfig.json',
  'pyrightconfig.json',
  'pyproject.toml',
  '.ruff.toml',
  'ruff.toml',
]);

function mismatch(file) {
  throw new Stop(
    `Commit stopped. The staged version of ${JSON.stringify(file)} differs from the working file. Review git diff and git diff --cached. Use git add only for the intended correction, or set aside unstaged edits and retry.`,
  );
}

function recreated(root, file) {
  const path = join(root, file);
  try {
    const current = lstatSync(path, { throwIfNoEntry: false });
    if (!current || current.isDirectory()) return false;
    let folder = root;
    for (const part of file.split('/')) {
      if (!readdirSync(folder).includes(part)) return false;
      folder = join(folder, part);
      if (folder !== path && lstatSync(folder).isSymbolicLink()) return false;
    }
    return true;
  } catch (error) {
    if (error.code === 'ENOTDIR') return false;
    throw error;
  }
}

function readIndex(repository, enabled) {
  const state = repository.git(
    '--no-optional-locks',
    'status',
    '--porcelain=v2',
    '--no-renames',
    '--untracked-files=no',
    '--ignore-submodules=none',
    '-z',
  );
  const files = [];
  for (const entry of state.split('\0').filter(Boolean)) {
    const parts = entry.split(' ');
    if (parts[0] !== '1' || parts.length < 9)
      throw new Stop('Commit stopped. Resolve the index conflict before committing.');
    const [staged, working] = parts[1];
    const file = parts.slice(8).join(' ');
    if (working !== '.' && (file === SETTINGS_FILE || (enabled && CONTROL_FILES.has(file)))) mismatch(file);
    if (staged === '.') continue;
    if (enabled && working !== '.') mismatch(file);
    if (staged === 'D') {
      if ((enabled || file === SETTINGS_FILE) && recreated(repository.folder, file)) mismatch(file);
    } else files.push(file);
  }
  return { files, state };
}

function checkVisibility(repository, files, enabled) {
  const watched = new Set(enabled ? [...CONTROL_FILES, ...files] : [SETTINGS_FILE]);
  const entries = repository.git('ls-files', '-v', '-z').split('\0');
  for (const entry of entries) {
    if (/^[a-zS] /.test(entry) && watched.has(entry.slice(2)))
      throw new Stop(
        `Git hides changes to ${JSON.stringify(entry.slice(2))}. Clear assume-unchanged or skip-worktree and review the file before committing.`,
      );
  }
}

export function commitInput(repository, enabled = true) {
  const { files, state } = readIndex(repository, enabled);
  checkVisibility(repository, files, enabled);
  function verify() {
    checkVisibility(repository, files, enabled);
    if (readIndex(repository, enabled).state !== state)
      throw new Stop('The index or working files changed during the commit check. Review git diff --cached and retry.');
  }
  return { files, verify };
}
