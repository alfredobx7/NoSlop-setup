import { isUtf8 } from 'node:buffer';
import { hash } from 'node:crypto';
import { mkdirSync, readdirSync } from 'node:fs';
import { placeInMemory } from './memory.mjs';
import { NotJudged, Stop } from './stop.mjs';

const MOST_MILLISECONDS = 10 * 60 * 1000;
const SAFE_SETTINGS = 'core.protectNTFS=true core.protectHFS=true core.fsmonitor=false fetch.fsckObjects=true'
  .split(' ')
  .flatMap((setting) => ['-c', setting]);

function folderWithoutHooks(repository) {
  const folder = placeInMemory(repository, 'no-hooks');
  mkdirSync(folder, { recursive: true });
  if (readdirSync(folder).length > 0) {
    throw new NotJudged(`Nothing was judged: ${folder} must stay empty, so that git runs no hooks. Empty it.`);
  }
  return folder;
}

export function readGit(repository, args, problem) {
  const noHooks = ['-c', `core.hooksPath=${folderWithoutHooks(repository)}`];
  try {
    return repository.gitBytes(MOST_MILLISECONDS, ...noHooks, ...SAFE_SETTINGS, ...args);
  } catch (error) {
    throw new NotJudged(problem, error.message);
  }
}

export function readTree(repository, commit) {
  const problem = `Git could not list the files of ${commit}. Look at the output, and run the command again.`;
  const list = readGit(repository, ['ls-tree', '-r', '-t', '-z', '--full-tree', commit], problem);
  if (!isUtf8(list)) {
    throw new Stop('The commit is stopped: a file name is not UTF-8 and can hide what it is. Rename the file.');
  }
  const entries = list.toString().matchAll(/(?<mode>\d+) (?<type>\w+) (?<id>\w+)\t(?<path>[^\0]*)\0/g);
  return new Map(Array.from(entries, ({ groups: { path, ...entry } }) => [path, entry]));
}

const isFile = (tree, path) => tree.has(path) && tree.get(path).type !== 'tree';

export const changesBetween = (before, after) =>
  [...new Set([...before.keys(), ...after.keys()])]
    .filter((path) => before.get(path)?.id !== after.get(path)?.id || before.get(path)?.mode !== after.get(path)?.mode)
    .filter((path) => isFile(before, path) || isFile(after, path))
    .sort();

function hashFile(repository, { mode, id }, path) {
  const problem = `Git could not read ${path}. Look at the output, and make the file smaller if it is very large.`;
  return mode.startsWith('100') ? hash('sha256', readGit(repository, ['cat-file', 'blob', id], problem)) : null;
}

export const isInside = (path, wanted) => `${path}/`.startsWith(`${wanted.replace(/\/$/, '')}/`);

export function describeFiles(repository, tree, wanted) {
  return [...tree.keys()]
    .filter((path) => isFile(tree, path) && isInside(path, wanted))
    .map((path) => ({ path, mode: tree.get(path).mode, sha256: hashFile(repository, tree.get(path), path) }));
}
