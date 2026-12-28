import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { SUFFIX } from '../../installed-programs.mjs';
import { PRIVATE_FOLDER } from '../../tool-places.mjs';
import { asObject } from '../text-files.mjs';
import { foldersUp, installedIn } from './node-packages.mjs';
import { packagesInFolder, plainName, versionInEnvironment } from './python-installed.mjs';
import { compareForNode, compareForPython } from './versions.mjs';

const LIST = 'checks/tools.json';

export const privateFolder = (project) => join(project.repository.commonFolder, PRIVATE_FOLDER);

function pythonIn(folder, name) {
  const version = packagesInFolder(folder).get(plainName(name));
  return version ? { version, path: folder } : null;
}

const entry = (kind, name, wanted, installed, compare) => ({
  name,
  file: LIST,
  group: kind,
  isNeeded: true,
  wanted: String(wanted),
  installed,
  compare,
});

export function readCheckTools(project) {
  const { npm, python } = asObject(project.readObject(LIST));
  const folder = privateFolder(project);
  return [
    ...Object.entries(asObject(npm)).map(([name, wanted]) =>
      entry('npm', name, wanted, installedIn(folder, name), compareForNode),
    ),
    ...Object.entries(asObject(python)).map(([name, wanted]) =>
      entry('Python', name, wanted, pythonIn(join(folder, name), name), (exact, found) =>
        compareForPython(`==${exact}`, found),
      ),
    ),
  ];
}

export function findCheckPackage(project, name) {
  const isPrivate = name in asObject(asObject(project.readObject(LIST)).npm);
  const own = isPrivate ? [] : foldersUp(project.folder);
  return [...own, privateFolder(project)].map((folder) => installedIn(folder, name)).find(Boolean) ?? null;
}

const programPlaces = (environment) => ['Scripts', 'bin'].map((folder) => join(environment, folder, `ruff${SUFFIX}`));

export function findCheckRuff(project, programs) {
  const own = ['.tools/ruff', '.venv', 'venv'].map((place) => project.pathOf(place));
  const environment = [...own, join(privateFolder(project), 'ruff')].find((place) =>
    programPlaces(place).some((path) => existsSync(path)),
  );
  if (!environment) {
    return programs.ruff?.version ? { version: programs.ruff.version, path: programs.ruff.asked } : null;
  }
  const version = versionInEnvironment(environment, 'ruff');
  return version
    ? { version, path: environment }
    : { problem: 'It is installed, but its version could not be read', path: environment };
}
