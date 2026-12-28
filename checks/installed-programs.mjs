import { accessSync, constants, existsSync, realpathSync, statSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { isInside, withParents } from './real-places.mjs';

export const SUFFIX = process.platform === 'win32' ? '.exe' : '';
const KEEPS_THE_PROJECT_OUT = 'NoDefaultCurrentDirectoryInExePath';
const IS_SET_BY_THE_USER = process.env[KEEPS_THE_PROJECT_OUT] !== undefined;

process.env[KEEPS_THE_PROJECT_OUT] = '1';

export function asTheUserHadIt(environment) {
  const isKept = (entry) => IS_SET_BY_THE_USER || entry[0] !== KEEPS_THE_PROJECT_OUT;
  return Object.fromEntries(Object.entries(environment).filter(isKept));
}

function canStart(path) {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

export const projectAround = (folder) =>
  realpathSync.native(withParents(folder).find((parent) => existsSync(join(parent, '.git'))) ?? folder);

export const programsOnPath = (name) =>
  (process.env.PATH ?? '')
    .split(delimiter)
    .map((folder) => resolve(folder, name + SUFFIX))
    .filter(canStart);

export function programOutside(name) {
  const project = projectAround(process.cwd());
  const isOutside = (path) =>
    [realpathSync.native(dirname(path)), realpathSync.native(path)].every((place) => !isInside(project, place));
  return isAbsolute(name)
    ? name
    : (programsOnPath(name).find(isOutside) ?? join(dirname(process.execPath), name + SUFFIX));
}
