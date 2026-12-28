import { existsSync, mkdirSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { PACKAGE_FOLDERS } from './installed-packages.mjs';
import { isInside, whereItLeads, withParents } from './real-places.mjs';
import { copyFile, linkToFolder } from './separate-copy.mjs';

const isInstalled = (path) => path.split(sep).some((part) => PACKAGE_FOLDERS.includes(part));

export function linkPackages({ folder, mainFolder }, copy, packages) {
  const roots = [folder, mainFolder].map((root) => realpathSync.native(root));

  const placeInCopy = (target) => {
    const root = roots.find((candidate) => isInside(candidate, target));
    const place = root === undefined ? null : relative(root, target);
    return place === null || isInstalled(place) ? target : join(copy, place);
  };

  const linkEach = (from, to) => {
    mkdirSync(to, { recursive: true });
    for (const name of readdirSync(from).filter((entry) => !entry.startsWith('.'))) {
      const target = whereItLeads(join(from, name));
      if (target !== null) {
        bring(name, target, join(to, name));
      }
    }
  };

  const bring = (name, target, to) => {
    const isFolder = statSync(target).isDirectory();
    if (isFolder && name.startsWith('@')) {
      linkEach(target, to);
    } else if (existsSync(placeInCopy(target)) && !existsSync(to)) {
      const place = isFolder ? linkToFolder : copyFile;
      place(placeInCopy(target), to);
    }
  };

  for (const name of packages) {
    linkEach(join(folder, name), join(copy, name));
  }
  const above = withParents(dirname(folder)).map((parent) => join(parent, 'node_modules'));
  for (const outer of above.filter(existsSync)) {
    linkEach(outer, join(dirname(copy), 'node_modules'));
  }
}
