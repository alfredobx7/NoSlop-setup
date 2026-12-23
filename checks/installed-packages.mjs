import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

const PYTHON_FOLDERS = ['.venv', 'venv', '.tools'];

export function installedPackages(project, copy, packageFiles) {
  const packageFolders = new Set(['.', ...packageFiles.map(dirname)].map((folder) => join(folder, 'node_modules')));
  return [...packageFolders, ...PYTHON_FOLDERS].filter(
    (folder) =>
      existsSync(join(project, folder)) && !existsSync(join(copy, folder)) && existsSync(dirname(join(copy, folder))),
  );
}
