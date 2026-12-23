import { existsSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, parse, relative, sep } from 'node:path';

const PACKAGES = 'node_modules';

export const isInside = (folder, path) => {
  const place = relative(folder, path);
  return place !== '..' && !place.startsWith(`..${sep}`) && !isAbsolute(place);
};

export function whereItLeads(link) {
  try {
    return realpathSync.native(link);
  } catch (error) {
    if (['ENOENT', 'ELOOP'].includes(error.code)) {
      return null;
    }
    throw error;
  }
}

export function withParents(path) {
  const parent = dirname(path);
  return parent === path ? [path] : [path, ...withParents(parent)];
}

export const nearestThatExists = (path) => withParents(path).find((folder) => existsSync(folder));

function outerPackages(root, target) {
  const parts = relative(root, target).split(sep);
  const depth = parts.indexOf(PACKAGES);
  return depth < 0 ? null : join(root, ...parts.slice(0, depth + 1));
}

const packagesAbove = (target) =>
  withParents(target)
    .map((folder) => join(folder, PACKAGES))
    .filter((folder) => existsSync(folder));

export function neededFor({ root, project }, target) {
  const packages = outerPackages(root, target);
  const isShared = (folder) => isInside(root, folder) && (root === project || !isInside(dirname(folder), project));
  return packages ? [packages] : [target, ...packagesAbove(target).filter(isShared)];
}

export const rootOfDrive = (path) => parse(path).root;

export const nameOfDrive = (root) => root.replace(/[^a-z0-9]+/gi, '') || 'root';
