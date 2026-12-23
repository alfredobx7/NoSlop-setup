import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { foldersUp } from './node-packages.mjs';

const ENVIRONMENTS = ['.venv', 'venv'];
const INFO = /^(.+?)-([^-]+)(?:-py[\d.]+)?\.(?:dist|egg)-info$/;

export const plainName = (name) => name.toLowerCase().replace(/[-_.]+/g, '-');

const namesIn = (folder) => (existsSync(folder) ? readdirSync(folder) : []);

export function packagesInFolder(folder) {
  const found = namesIn(folder)
    .map((name) => INFO.exec(name))
    .filter(Boolean);
  return new Map(found.map(([, name, version]) => [plainName(name), version]));
}

function packageFolders(environment) {
  const inLib = namesIn(join(environment, 'lib'))
    .filter((name) => /^python\d/.test(name))
    .flatMap((name) => ['lib', 'lib64'].map((lib) => join(environment, lib, name, 'site-packages')));
  return [join(environment, 'Lib', 'site-packages'), ...inLib].filter(existsSync);
}

export const versionInEnvironment = (environment, name) =>
  [environment, ...packageFolders(environment)]
    .map((folder) => packagesInFolder(folder).get(plainName(name)))
    .find(Boolean);

export function findEnvironment(project, file) {
  const place = foldersUp(dirname(file))
    .flatMap((folder) => ENVIRONMENTS.map((name) => join(folder, name)))
    .find((folder) => existsSync(project.pathOf(folder)));
  if (!place) {
    return null;
  }
  const folders = packageFolders(project.pathOf(place));
  return {
    name: project.nameOf(project.pathOf(place)),
    packages: folders.length > 0 ? new Map(folders.flatMap((folder) => [...packagesInFolder(folder)])) : null,
  };
}
