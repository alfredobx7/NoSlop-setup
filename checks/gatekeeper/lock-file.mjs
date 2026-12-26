import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { readJson } from '../files.mjs';
import { describeFiles } from './git-data.mjs';
import { placeInMemory } from './memory.mjs';
import { NotJudged, Stop } from './stop.mjs';

const pathOfLock = (repository, task) => placeInMemory(repository, 'locks', `${task}.json`);
const isText = (value) => typeof value === 'string';

const isWhole = (lock) =>
  [lock?.sandbox, lock?.branch].every(isText) &&
  lock.tests?.length > 0 &&
  lock.tests.every(
    ({ path, files }) =>
      files?.length > 0 && [path, ...files.flatMap((file) => [file.path, file.mode, file.sha256])].every(isText),
  );

export function readLock(repository, task) {
  const path = pathOfLock(repository, task);
  const lock = readJson(path);
  if (!isWhole(lock)) {
    throw new NotJudged(
      `The task "${task}" could not be judged: its lock ${path} is missing or broken, so nobody knows if its tests were changed. Lock the tests first: node checks/gatekeeper/lock.mjs ${task} --from <sandbox>/<branch> --tests <file or folder>. If the file is broken, put it back from a copy, or use a new task name.`,
    );
  }
  return lock;
}

export function lockPath(repository, tree, path) {
  const files = describeFiles(repository, tree, path);
  if (files.length === 0 || files.some(({ sha256 }) => sha256 === null)) {
    throw new Stop(
      `No lock is made: ${path} is missing in the commit, or has something else than ordinary files, so it cannot be compared later. Correct --tests, or commit the tests as ordinary files.`,
    );
  }
  return { path, files };
}

export function saveLock(repository, task, lock) {
  const path = pathOfLock(repository, task);
  mkdirSync(dirname(path), { recursive: true });
  try {
    writeFileSync(path, `${JSON.stringify(lock, null, 2)}\n`, { flag: 'wx' });
  } catch (error) {
    const problem = `No lock is made: the task "${task}" already has one, and a lock is never overwritten, so that nobody can weaken the tests. Use a new task name if the tests must change.`;
    throw error.code === 'EEXIST' ? new Stop(problem) : error;
  }
}
