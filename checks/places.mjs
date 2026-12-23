import { accessSync, constants, existsSync, lstatSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';

export const NOT_WRITABLE = {
  outside: ' (leads out of the project)',
  dangling: ' (a link that points to nothing)',
  linked: ' (a link to another file)',
  shared: ' (a hard link: the same file has a second name somewhere else)',
  blocked: ' (a file is where a folder is needed, or the other way around)',
  protected: ' (write-protected)',
};

function linkOrFile(path) {
  try {
    return lstatSync(path, { throwIfNoEntry: false });
  } catch (error) {
    if (error.code === 'ENOTDIR') {
      return undefined;
    }
    throw error;
  }
}

const closestExisting = (path) => (linkOrFile(path) ? path : closestExisting(dirname(path)));

function isInside(folder, path) {
  const way = relative(realpathSync.native(folder), realpathSync.native(path));
  return way !== '..' && !way.startsWith(`..${sep}`) && !isAbsolute(way);
}

function isProtected(path) {
  try {
    accessSync(path, constants.W_OK);
    return false;
  } catch {
    return true;
  }
}

const MAY_BE_THE_SAME_FILE = ['AGENTS.md', 'CLAUDE.md'];

function hasNameElsewhere(projectRoot, path) {
  const { nlink, ino, dev } = statSync(path, { bigint: true });
  const names = MAY_BE_THE_SAME_FILE.map((name) =>
    lstatSync(join(projectRoot, name), { bigint: true, throwIfNoEntry: false }),
  ).filter((twin) => twin?.ino === ino && twin.dev === dev);
  return nlink > Math.max(names.length, 1);
}

export function whyNotWritable(projectRoot, path) {
  const closest = closestExisting(path);
  if (!existsSync(closest)) {
    return 'dangling';
  }
  if (!isInside(projectRoot, closest)) {
    return 'outside';
  }
  if (statSync(closest).isDirectory() === (closest === path)) {
    return 'blocked';
  }
  if (closest === path && hasNameElsewhere(projectRoot, path)) {
    return 'shared';
  }
  if (isProtected(closest)) {
    return 'protected';
  }
  return linkOrFile(closest).isSymbolicLink() && closest === path ? 'linked' : null;
}

export function linkOutOf(projectRoot, file) {
  const parts = file.split('/');
  const paths = parts.map((_, index) => parts.slice(0, index + 1).join('/'));
  return paths.find((path) => {
    const place = join(projectRoot, path);
    return Boolean(linkOrFile(place)) && (!existsSync(place) || !isInside(projectRoot, place));
  });
}
