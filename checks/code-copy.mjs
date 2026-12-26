import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { installedPackages } from './installed-packages.mjs';
import { separateCopy } from './separate-copy.mjs';

function removeFolder(folder) {
  try {
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  } catch (error) {
    console.error(`A temporary folder could not be removed: ${folder} (${error.code})`);
  }
}

export async function withFolder(work) {
  const folder = mkdtempSync(join(realpathSync(tmpdir()), 'noslop-copy-'));
  try {
    return await work(folder);
  } finally {
    removeFolder(folder);
  }
}

export function bringAlong(repository, revision, copy, alsoCopy) {
  const packageFiles = repository.filesIn(revision).filter((file) => /(^|\/)package\.json$/.test(file));
  const packages = installedPackages(repository.folder, copy, packageFiles);
  const outside = join(dirname(copy), 'outside');
  [...alsoCopy.filter((file) => existsSync(join(repository.folder, file))), ...packages].forEach(
    separateCopy(repository.folder, copy, { filesInGit: repository.filesNow(), outside }),
  );
  return packages;
}

export const withCopyOf = (repository, revision, alsoCopy, work) =>
  withFolder((folder) => {
    const copy = join(folder, 'project');
    mkdirSync(copy);
    const index = { GIT_INDEX_FILE: join(folder, 'index') };
    repository.gitWith(index, 'read-tree', revision);
    repository.gitWith(index, 'checkout-index', '--all', `--prefix=${copy.replaceAll(sep, '/')}/`);
    bringAlong(repository, revision, copy, alsoCopy);
    return work(copy);
  });
