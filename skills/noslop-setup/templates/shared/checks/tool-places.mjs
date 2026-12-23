import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { readJson } from './files.mjs';
import { Repository } from './git.mjs';

export const SUFFIX = process.platform === 'win32' ? '.exe' : '';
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

export function packageFolder(project, name) {
  const places = isPrivate(project, name) ? privateToolsIfAny() : [project, ...privateToolsIfAny()];
  const found = places.map((folder) => findPackage(folder, name)).find(Boolean);
  if (!found) {
    throw new Error(`${name} is not installed. Install the project's packages, and run node checks/install-tools.mjs.`);
  }
  return found;
}

export const nodeTool = (project, name, script, ...args) => [
  process.execPath,
  [join(packageFolder(project, name), ...script), ...args],
];

export function pythonTool(project, name) {
  const places = [join('.tools', name, 'bin'), join('.venv', SCRIPTS), join('venv', SCRIPTS)];
  return (
    [...places.map((place) => join(project, place)), ...privateToolsIfAny().map((folder) => join(folder, name, 'bin'))]
      .map((place) => join(place, name + SUFFIX))
      .find(existsSync) ?? name
  );
}
