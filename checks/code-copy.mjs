import { lstatSync, mkdtempSync, realpathSync, rmSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { copyFiles } from './files.mjs';
import { linkInstalledPackages } from './installed-packages.mjs';

function removeLink(path) {
  if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
    unlinkSync(path);
  }
}

function removeFolder(folder) {
  try {
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  } catch (error) {
    console.error(`A temporary folder could not be removed: ${folder} (${error.code})`);
  }
}

export async function withFolder(work) {
  const folder = mkdtempSync(join(realpathSync(tmpdir()), 'noslop-copy-'));
  const links = [];
  try {
    return await work(folder, links);
  } finally {
    links.forEach(removeLink);
    removeFolder(folder);
  }
}

export const withCopyOf = (repository, revision, alsoCopy, work) =>
  withFolder((folder, links) => {
    const index = { GIT_INDEX_FILE: join(folder, '.noslop-index') };
    repository.gitWith(index, 'read-tree', revision);
    repository.gitWith(index, 'checkout-index', '--all', `--prefix=${folder.replaceAll(sep, '/')}/`);
    rmSync(index.GIT_INDEX_FILE);
    copyFiles(repository.folder, folder, alsoCopy);
    const packageFiles = repository.filesIn(revision).filter((file) => /(^|\/)package\.json$/.test(file));
    linkInstalledPackages(repository.folder, folder, packageFiles, links);
    return work(folder);
  });
