import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { installedPackages } from './installed-packages.mjs';
import { linkPackages } from './linked-packages.mjs';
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
  const bring = separateCopy(repository.folder, copy, { filesInGit: repository.filesNow(), outside });
  alsoCopy.filter((file) => existsSync(join(repository.folder, file))).forEach(bring);
  if (repository.tree) {
    linkPackages(repository, copy, packages);
  } else {
    packages.forEach(bring);
  }
  return packages;
}

const LINES_AS_COMMITTED = ['-c', 'core.autocrlf=false', '-c', 'core.eol=lf'];

export const withFilesOf = (repository, revision, work) =>
  withFolder((folder) => {
    const copy = join(folder, 'project');
    mkdirSync(copy);
    const index = { GIT_INDEX_FILE: join(folder, 'index') };
    const inCopy = [
      ...LINES_AS_COMMITTED,
      `--git-dir=${repository.git('rev-parse', '--absolute-git-dir')}`,
      `--work-tree=${copy}`,
    ];
    const writeFiles = () => repository.gitWith(index, ...inCopy, 'checkout-index', '--all', '--force', '--index');
    repository.gitWith(index, 'read-tree', '--no-sparse-checkout', revision);
    writeFiles();
    return work(copy, writeFiles);
  });

export const withCopyOf = (repository, revision, alsoCopy, work) =>
  withFilesOf(repository, revision, (copy, writeFiles) => {
    bringAlong(repository, revision, copy, alsoCopy);
    if (repository.tree && alsoCopy.length > 0) {
      writeFiles();
    }
    return work(copy);
  });
