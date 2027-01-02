import '../../templates/shared/checks/installed-programs.mjs';
import { readFileSync } from 'node:fs';
import { Repository } from '../../templates/shared/checks/git.mjs';
import { isAgentSession } from '../../templates/shared/checks/hooks/agent-session.mjs';
import { MAIN_ONLY } from './guard-text.mjs';
import { isHandedOver } from './handed-over.mjs';

const NO_COMMIT = /^0+$/;
const MAIN = ['refs/heads/main', 'refs/heads/master'];

const COMMIT_REFUSED =
  'Nothing was committed: an agent cannot commit in this project. Give the change to the tool build of the server noslop. If the setup is not ready, finish it first. Never turn this hook off.';
const pushRefused = (ref) =>
  `Nothing was pushed: the code for ${ref} has not been approved by the gatekeeper of this project. Give the change to the tool build, which runs every check and opens the pull request. If the setup is not ready, finish it first. An agent never turns this hook off.`;

function isOnRemote(repository, commit, remote) {
  const work = repository.tryGit('rev-parse', '--verify', '--quiet', `${commit}^{commit}`);
  return Boolean(work) && repository.tryGit('rev-list', '--max-count=1', work, '--not', `--remotes=${remote}`) === '';
}

function mainBranches(repository, remote) {
  const head = repository.tryGit('symbolic-ref', '--quiet', `refs/remotes/${remote}/HEAD`);
  return head ? [...MAIN, head.replace(`refs/remotes/${remote}/`, 'refs/heads/')] : MAIN;
}

const isEmptyRemote = (repository, url) => repository.tryGit('ls-remote', '--', url) === '';

function demandApproved(repository, { remote, url, input, isMainOnly }) {
  const mains = mainBranches(repository, remote);
  const pushes = input
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split(' '));
  const refused = pushes.find(
    ([, commit, ref]) =>
      !NO_COMMIT.test(commit) &&
      !isHandedOver(repository, commit, ref) &&
      (mains.includes(ref) || (!isMainOnly && !isOnRemote(repository, commit, remote))),
  );
  if (!refused || (!isAgentSession() && isEmptyRemote(repository, url))) return;
  throw new Error(pushRefused(refused[2]));
}

const demandPerson = () => {
  if (isAgentSession()) throw new Error(COMMIT_REFUSED);
};

const [name, remote, url] = process.argv.slice(2);
const isMainOnly = name === MAIN_ONLY;
try {
  if (isMainOnly || name === 'pre-push') {
    demandApproved(new Repository(process.cwd()), { remote, url, input: readFileSync(0, 'utf8'), isMainOnly });
  } else demandPerson();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
