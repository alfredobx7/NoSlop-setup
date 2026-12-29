import { existsSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { readJson } from './files.mjs';
import { Repository } from './git.mjs';
import { programsOnPath, projectAround, SUFFIX } from './installed-programs.mjs';
import { withParents } from './real-places.mjs';

const SCRIPTS = process.platform === 'win32' ? 'Scripts' : 'bin';
export const PRIVATE_FOLDER = join('noslop', 'tools');

export const privateTools = () => join(new Repository(process.cwd()).commonFolder, PRIVATE_FOLDER);

function findPackage(folder, name) {
  try {
    return dirname(createRequire(join(folder, 'package.json')).resolve(`${name}/package.json`));
  } catch {
    return null;
  }
}

const isPrivate = (project, name) => name in (readJson(join(project, 'checks', 'tools.json'))?.npm ?? {});

export function privateToolsIfAny() {
  try {
    return [privateTools()];
  } catch {
    return [];
  }
}

function packageFolder(project, name) {
  const places = isPrivate(project, name) ? privateToolsIfAny() : [project, ...privateToolsIfAny()];
  const found = places.map((folder) => findPackage(folder, name)).find(Boolean);
  if (!found) {
    throw new Error(`${name} is not installed. Install the project's packages, and run node checks/install-tools.mjs.`);
  }
  return found;
}

function pythonTool(project, name) {
  const places = [join('.tools', name, 'bin'), join('.venv', SCRIPTS), join('venv', SCRIPTS)];
  return (
    [...places.map((place) => join(project, place)), ...privateToolsIfAny().map((folder) => join(folder, name, 'bin'))]
      .map((place) => join(place, name + SUFFIX))
      .find(existsSync) ?? programsOnPath(name)[0]
  );
}

function stopWhenInCommit(folders, files, path, packageName) {
  const plain = (file) => file.replaceAll('\\', '/').toLowerCase();
  const inCommit = new Map(files.map((file) => [plain(file), file]));
  const names = [path, realpathSync.native(path)]
    .flatMap(withParents)
    .flatMap((place) => folders.map((folder) => plain(relative(folder, place))));
  const isPartOfTool = (file) => packageName && plain(file).startsWith(`node_modules/${packageName.split('/')[0]}/`);
  const found = names.map((name) => inCommit.get(name)).find(Boolean) ?? files.find(isPartOfTool);
  if (found) {
    throw new Error(
      `${found} is a program in the commit, so it was not started. Take it out with git rm --cached, and install the tool from the lists of packages.`,
    );
  }
}

export function findTool({ folder, files }, { program, packageName, script, isNative }) {
  const path = packageName ? join(packageFolder(folder, packageName), ...script) : pythonTool(folder, program);
  if (!path) {
    throw new Error('it is not installed');
  }
  stopWhenInCommit([realpathSync.native(folder), projectAround(process.cwd())], files, path, packageName);
  return packageName && !isNative ? [process.execPath, path] : [path];
}
