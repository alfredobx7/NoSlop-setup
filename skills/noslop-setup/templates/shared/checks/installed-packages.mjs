import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

const NODE_FOLDER = 'node_modules';
const PYTHON_FOLDERS = ['.venv', 'venv', '.tools'];
export const PACKAGE_FOLDERS = [NODE_FOLDER, ...PYTHON_FOLDERS];

export function installedPackages(project, copy, packageFiles) {
  const packageFolders = new Set(['.', ...packageFiles.map(dirname)].map((folder) => join(folder, NODE_FOLDER)));
  return [...packageFolders, ...PYTHON_FOLDERS].filter(
    (folder) =>
      existsSync(join(project, folder)) && !existsSync(join(copy, folder)) && existsSync(dirname(join(copy, folder))),
  );
}
