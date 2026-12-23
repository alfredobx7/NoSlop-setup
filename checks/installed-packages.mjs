import { cpSync, existsSync, mkdirSync, readdirSync, realpathSync, symlinkSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';

const PYTHON_FOLDERS = ['.venv', 'venv', '.tools'];
const PROGRAMS = '.bin';
const PNPM_STORE = '.pnpm';

const packageNames = (folder) =>
  readdirSync(folder, { withFileTypes: true })
    .filter((entry) => !entry.isFile() && !entry.name.startsWith('.'))
    .flatMap(({ name }) =>
      name.startsWith('@') ? readdirSync(join(folder, name)).map((inner) => join(name, inner)) : [name],
    );

const foldersIn = (folder) =>
  existsSync(folder)
    ? readdirSync(folder, { withFileTypes: true })
        .filter((entry) => !entry.isFile())
        .map(({ name }) => name)
    : [];

function workspacePath(root, path) {
  if (!existsSync(path)) {
    return null;
  }
  const inside = relative(root, realpathSync(path));
  return inside.startsWith('..') || inside.includes(':') || inside.split(sep).includes('node_modules') ? null : inside;
}

export function linkInstalledPackages(project, copy, packageFiles, links) {
  const link = (target, path) => {
    mkdirSync(dirname(path), { recursive: true });
    symlinkSync(target, path, 'junction');
    links.push(path);
  };
  const root = realpathSync(project);
  const folders = new Set(['.', ...packageFiles.map(dirname)].map((folder) => join(folder, 'node_modules')));
  for (const folder of folders) {
    const installed = join(project, folder);
    const copied = join(copy, folder);
    if (!existsSync(installed) || existsSync(copied) || !existsSync(dirname(copied))) {
      continue;
    }
    mkdirSync(copied);
    for (const name of packageNames(installed)) {
      const workspace = workspacePath(root, join(installed, name));
      link(workspace ? join(copy, workspace) : join(installed, name), join(copied, name));
    }
    for (const name of foldersIn(join(installed, PNPM_STORE))) {
      link(join(installed, PNPM_STORE, name), join(copied, PNPM_STORE, name));
    }
    if (existsSync(join(installed, PROGRAMS))) {
      cpSync(realpathSync(join(installed, PROGRAMS)), join(copied, PROGRAMS), {
        recursive: true,
        verbatimSymlinks: true,
      });
    }
  }
  for (const folder of PYTHON_FOLDERS.filter(
    (name) => existsSync(join(project, name)) && !existsSync(join(copy, name)),
  )) {
    link(join(project, folder), join(copy, folder));
  }
}
