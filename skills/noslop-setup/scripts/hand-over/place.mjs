import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { projectOn } from '../../templates/shared/checks/pull-request/github.mjs';
import { isGuard } from '../project-side/guard-text.mjs';
import { isPartOf, mainOnOrigin } from '../follow-main/newest-main.mjs';

const hookBeforePush = (source) =>
  join(resolve(source.folder, source.git('rev-parse', '--git-path', 'hooks')), 'pre-push');

function hasOneAddress(source) {
  const fetched = source.tryGit('remote', 'get-url', '--all', 'origin');
  const pushed = source.tryGit('remote', 'get-url', '--push', '--all', 'origin');
  return fetched !== null && fetched === pushed && !fetched.includes('\n');
}

export function whyNotGitHub(source, main) {
  if (projectOn(source) === null) return 'The project has no address on GitHub.';
  if (!hasOneAddress(source)) {
    return 'Git pushes this project to another address than it fetches from, or to several. The user pushes the branch and opens the pull request.';
  }
  const hook = hookBeforePush(source);
  if (existsSync(hook) && !isGuard(readFileSync(hook, 'utf8'))) {
    return `The project has a hook of its own, ${hook}, and it must run at the push. The user pushes the branch with git push and opens the pull request.`;
  }
  const onGitHub = mainOnOrigin(source);
  if (onGitHub === null) return 'The branch main is not on GitHub yet. The user pushes it first.';
  return isPartOf(source, main, onGitHub)
    ? null
    : 'The code builds on commits in main that are not on GitHub yet. The user decides if they go there first.';
}
