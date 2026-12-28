import { Repository } from './git.mjs';
import { SettingsError } from './settings.mjs';

export function stagedTree(repository) {
  if (repository.git('ls-files', '--unmerged') !== '') {
    throw new SettingsError('There is a conflict in the index. Resolve it, add the files with git add, and try again.');
  }
  return repository.git('write-tree');
}

export const asStaged = (repository) =>
  Object.assign(new Repository(repository.folder, repository.index), { tree: stagedTree(repository) });
