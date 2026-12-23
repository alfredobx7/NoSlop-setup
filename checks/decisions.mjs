import { SettingsError } from './settings.mjs';

const keyFor = (branch) => `branch.${branch}.noslopDecision`;

export const readDecisions = (repository) =>
  (repository.tryGit('config', '--null', '--get-all', keyFor(repository.branch)) ?? '').split('\0').filter(Boolean);

export function addDecision(repository, text) {
  if (repository.tryGit('symbolic-ref', '--quiet', 'HEAD') === null) {
    throw new SettingsError('A decision belongs to a branch. Switch to a branch first.');
  }
  repository.git('config', '--local', '--add', keyFor(repository.branch), text);
}
