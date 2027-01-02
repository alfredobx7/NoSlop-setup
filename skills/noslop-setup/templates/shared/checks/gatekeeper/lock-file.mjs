import { existsSync } from 'node:fs';
import { readJson, writeWhole } from '../files.mjs';
import { describeFiles } from './git-data.mjs';
import { placeInMemory } from './memory.mjs';
import { makeNewFile } from './new-file.mjs';
import { NotJudged, Stop } from './stop.mjs';

const pathOfLock = (repository, task) => placeInMemory(repository, 'locks', `${task}.json`);
const isText = (value) => typeof value === 'string';

const isWhole = (lock) =>
  [lock?.handIn ?? lock?.sandbox, lock?.branch].every(isText) &&
  (lock.handIn !== undefined || lock.tests?.length > 0) &&
  Array.isArray(lock.tests) &&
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

export function saveHandIn(repository, task, { commit, tests }) {
  const path = pathOfLock(repository, task);
  const known = readJson(path);
  if (existsSync(path) && known?.handIn === undefined) {
    throw new Stop(`Nothing was handed in: the task "${task}" already has locked tests. Use a new name.`);
  }
  writeWhole(path, `${JSON.stringify({ handIn: commit, branch: task, tests }, null, 2)}\n`);
}

export function saveLock(repository, task, lock) {
  if (!makeNewFile(pathOfLock(repository, task), `${JSON.stringify(lock, null, 2)}\n`)) {
    throw new Stop(
      `No lock is made: the task "${task}" already has one, and a lock is never overwritten, so that nobody can weaken the tests. Use a new task name if the tests must change.`,
    );
  }
}
