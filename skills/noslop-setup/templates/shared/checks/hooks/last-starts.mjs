import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const EVENT_NAME = /^[a-z-]+$/;

const fileFor = (repository, event) => join(repository.commonFolder, 'noslop', `last-start-of-${event}`);

export const hooksFolderOf = (repository) =>
  repository.git('rev-parse', '--path-format=absolute', '--git-path', 'hooks');

const isSameFolder = (one, other) => relative(realpathSync.native(one), realpathSync.native(other)) === '';

export function saveStart(repository, event) {
  if (!EVENT_NAME.test(event)) {
    return;
  }
  try {
    mkdirSync(join(repository.commonFolder, 'noslop'), { recursive: true });
    writeFileSync(fileFor(repository, event), `${new Date().toISOString()}\n${hooksFolderOf(repository)}`);
  } catch {
    return;
  }
}

export function lastStart(repository, event, hooksFolder) {
  try {
    const [time, usedFolder] = readFileSync(fileFor(repository, event), 'utf8').split('\n');
    return isSameFolder(usedFolder, hooksFolder) ? Date.parse(time) : Number.NaN;
  } catch {
    return Number.NaN;
  }
}
