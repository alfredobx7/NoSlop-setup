import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { asObject, parseJson, readObject } from '../text-files.mjs';
import { compareForNode } from './versions.mjs';

const PACKAGE_FILE = /(^|\/)package\.json$/;
const NAME = /^(@[\w.~-]+\/)?(?!\.\.?$)[\w.~-]+$/;
const GROUPS = [
  { key: 'dependencies', group: 'dependency', isNeeded: true },
  { key: 'devDependencies', group: 'dev', isNeeded: true },
  { key: 'peerDependencies', group: 'peer', isNeeded: false },
  { key: 'optionalDependencies', group: 'optional', isNeeded: false },
];

export function foldersUp(folder) {
  const above = dirname(folder);
  return above === folder ? [folder] : [folder, ...foldersUp(above)];
}

export function installedIn(folder, name) {
  const path = join(folder, 'node_modules', name, 'package.json');
  if (!NAME.test(name) || !existsSync(path)) {
    return null;
  }
  try {
    const { version } = asObject(readObject(path));
    return typeof version === 'string' ? { version, path } : { problem: 'Its package.json has no version', path };
  } catch ({ message }) {
    return { problem: `Its package.json could not be read: ${message}`, path };
  }
}

function findInstalled(project, folder, name) {
  const found = foldersUp(folder)
    .map((place) => installedIn(project.pathOf(place), name))
    .find(Boolean);
  const usesPlugAndPlay = ['.pnp.cjs', '.pnp.js'].some((file) => existsSync(project.pathOf(file)));
  return (
    found ??
    (usesPlugAndPlay ? { problem: 'Yarn keeps its packages in .pnp.cjs, which this page does not read' } : null)
  );
}

function entriesIn(project, file, content) {
  const optional = asObject(content.optionalDependencies);
  return GROUPS.flatMap(({ key, group, isNeeded }) =>
    Object.entries(asObject(content[key]))
      .filter(([name]) => group === 'optional' || !(name in optional))
      .map(([name, wanted]) => ({
        name,
        file,
        group,
        isNeeded,
        wanted: String(wanted),
        installed: NAME.test(name)
          ? findInstalled(project, dirname(file), name)
          : { problem: 'This is not a valid package name, so it was not looked up' },
        compare: compareForNode,
      })),
  );
}

export function readNodePackages(project) {
  return project
    .files()
    .filter((file) => PACKAGE_FILE.test(file))
    .map((file) => {
      try {
        return { file, entries: entriesIn(project, file, asObject(parseJson(project.read(file)))), problem: null };
      } catch ({ message }) {
        return { file, entries: [], problem: message };
      }
    });
}
