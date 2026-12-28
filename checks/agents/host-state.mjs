import '../installed-programs.mjs';
import { execFileSync } from 'node:child_process';
import { lstatSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { readJson } from '../files.mjs';
import { cleanEnvironment } from '../process.mjs';
import { SETTINGS_FILE } from '../settings.mjs';
import { Stop } from './stop.mjs';

const PRIVATE_BRANCH = 'source';
const DEFAULT_BASE = 'origin/main';
const canonical = realpathSync.native;
const REVISION = /^[a-f0-9]{40}$/;
const TASK = /^noslop-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function contains(parent, child) {
  const part = relative(parent, child);
  return !isAbsolute(part) && part !== '..' && !part.startsWith(`..${sep}`);
}

function privateRoot(root, project) {
  const state = canonical(root);
  if (contains(canonical(project), state) || lstatSync(root).isSymbolicLink()) {
    throw new Stop('Keep trusted task records outside the project.');
  }
  return state;
}

function comparedBranch(source) {
  const { base = DEFAULT_BASE } = readJson(join(source, SETTINGS_FILE)) ?? {};
  return base.replace(/^origin\//, '');
}

export function prepareSource(root, project, base) {
  if (typeof base !== 'string' || !REVISION.test(base)) throw new Stop('Invalid base revision.');
  const source = mkdtempSync(join(privateRoot(root, project), 'source-'));
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: source,
      env: {
        ...cleanEnvironment(),
        NoDefaultCurrentDirectoryInExePath: '1',
        GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
        GIT_CONFIG_NOSYSTEM: '1',
      },
      stdio: 'pipe',
      windowsHide: true,
    });
  git('init', '--template=', '-b', PRIVATE_BRANCH);
  git(
    'fetch',
    '--depth=1',
    '--no-tags',
    '--no-recurse-submodules',
    '--no-write-fetch-head',
    '--',
    canonical(project),
    base,
  );
  git('checkout', '--no-recurse-submodules', '-B', PRIVATE_BRANCH, base);
  const compared = comparedBranch(source);
  if (compared !== PRIVATE_BRANCH) {
    git('branch', '--', compared, base);
  }
  return source;
}

function recordFile(root, project, name) {
  if (typeof name !== 'string' || !TASK.test(name)) throw new Stop('Invalid task name.');
  return join(privateRoot(root, project), `${name}.json`);
}

function validate(root, project, name, record) {
  const { task, mode, owner } = record;
  if (
    !['sandbox', 'gatekeeper'].includes(mode) ||
    owner !== canonical(project) ||
    task?.name !== name ||
    typeof task.id !== 'string' ||
    !task.id.trim() ||
    !['claude', 'codex'].includes(task.agent) ||
    typeof task.base !== 'string' ||
    !REVISION.test(task.base) ||
    typeof task.folder !== 'string' ||
    !task.folder.startsWith('/') ||
    canonical(task.project) !== task.project ||
    dirname(task.project) !== canonical(root) ||
    !/^source-[a-zA-Z0-9]{6}$/.test(basename(task.project))
  )
    throw new Stop('Invalid task registration for this project.');
  return record;
}

export function registerTask(root, project, task, mode) {
  const file = recordFile(root, project, task.name);
  const record = validate(root, project, task.name, { task, mode, owner: canonical(project) });
  writeFileSync(file, JSON.stringify(record), { mode: 0o600, flag: 'wx' });
}

export function readTask(root, project, name) {
  const file = recordFile(root, project, name);
  if (!lstatSync(file).isFile()) throw new Stop('Missing private task record.');
  return validate(root, project, name, JSON.parse(readFileSync(file, 'utf8')));
}
