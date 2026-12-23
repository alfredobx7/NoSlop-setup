import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';
import { Repository } from '../git.mjs';
import { once } from './rows.mjs';
import { readObject, readText, readTextIfThere, Unreadable } from './text-files.mjs';

const OUTSIDE = /^\.\.([\\/]|$)/;
const WITH_SECRETS = /(^|[\\/])\.env(\.[^\\/]*)?$/i;

function mainOf(repository) {
  if (relative(repository.folder, repository.mainFolder) === '') {
    return repository;
  }
  try {
    return new Repository(repository.mainFolder);
  } catch {
    return repository;
  }
}

function realPathOf(path) {
  try {
    return realpathSync.native(path);
  } catch {
    return path;
  }
}

const slashed = (path) => path.replaceAll('\\', '/');

function isInside(folder, path) {
  const way = relative(folder, path);
  return way !== '' && !OUTSIDE.test(way) && !isAbsolute(way);
}

export class Project {
  constructor(repository) {
    this.repository = mainOf(repository);
    this.folder = this.repository.folder;
    this.home = homedir();
    this.files = once(() => {
      const deleted = new Set(this.repository.git('ls-files', '--deleted', '-z').split('\0'));
      return [...new Set(this.repository.filesNow())].filter((file) => !deleted.has(file));
    });
  }

  pathOf(...parts) {
    return join(this.folder, ...parts);
  }

  safePathOf(file) {
    const path = isAbsolute(file) ? file : this.pathOf(file);
    const real = realPathOf(path);
    if (isInside(this.folder, path) && !isInside(realPathOf(this.folder), real) && real !== path) {
      throw new Unreadable('it is a link that leads out of the project');
    }
    if (WITH_SECRETS.test(real)) {
      throw new Unreadable('it leads to a file with secrets, which this page never opens');
    }
    return path;
  }

  read(file) {
    return readText(this.safePathOf(file));
  }

  readIfThere(file) {
    return readTextIfThere(this.safePathOf(file));
  }

  readObject(file, parse) {
    return readObject(this.safePathOf(file), parse);
  }

  holds(path) {
    return isInside(this.folder, path);
  }

  isAround(path) {
    const [folder, place] = [this.folder, path].map(realPathOf);
    return relative(folder, place) === '' || isInside(folder, place) || this.holds(path);
  }

  nameOf(path) {
    if (!isAbsolute(path)) {
      return path;
    }
    if (this.holds(path)) {
      return slashed(relative(this.folder, path));
    }
    return isInside(this.home, path) ? `~/${slashed(relative(this.home, path))}` : slashed(path);
  }
}
