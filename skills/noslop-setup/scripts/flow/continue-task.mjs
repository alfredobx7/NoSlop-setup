import { whyItFailed } from '../../templates/shared/checks/agents/start.mjs';
import { ownerOf } from '../../templates/shared/checks/gatekeeper/author.mjs';
import { Repository } from '../../templates/shared/checks/git.mjs';
import { personalChoices } from '../../templates/shared/checks/personal-settings.mjs';
import { activeBase } from '../../templates/shared/checks/agents/activation.mjs';
import { launchRegistered, restrictedHost } from './protected.mjs';
import { connectTask } from './task-remote.mjs';

const SOURCE = '/run/sandbox/source';
const NEWEST = 'refs/noslop/newest';
const FETCH = ['fetch', '--update-shallow', '--no-tags', '--no-recurse-submodules', '--no-write-fetch-head', '--'];

const isPartOf = (repository, base, newest) => repository.tryGit('merge-base', '--is-ancestor', base, newest) !== null;

export function comparedBranch(repository, commit) {
  const settings = repository.tryGit('show', `${commit}:checks/settings.json`);
  return JSON.parse(settings ?? '{}').base ?? 'origin/main';
}

export function taskToResume({ task, mode }, chosen) {
  if (mode !== chosen.mode) throw new Error('Execution mode changed. Start a new task.');
  if (task.agent !== chosen.agent) {
    throw new Error(`The task belongs to ${task.agent}. Resume it with --agent ${task.agent}.`);
  }
  return task;
}

async function bringNewest(host, repository, task, { compared, newest }) {
  const source = new Repository(task.project);
  source.git(...FETCH, repository.folder, `+${newest}:${NEWEST}`);
  if (source.commitOf(NEWEST) !== newest) throw new Error('Could not bring the newest main branch to the task.');
  const inside = ['exec', '-w', task.folder, task.name, 'git', ...FETCH, SOURCE, `+${NEWEST}:refs/remotes/${compared}`];
  const result = await host.execute(inside, { mostSeconds: 120 });
  if (whyItFailed(result)) throw new Error('Could not bring the newest main branch into the sandbox of the task.');
  return `\n\nThe main branch has moved to ${newest}. It is in this clone as ${compared}. If your commit is not on top of it yet, run git rebase ${compared}, solve what differs, install the packages again if the lock file changed, and run the tests.`;
}

async function commitAsOwner(host, repository, { name: box, folder }) {
  for (const [key, value] of Object.entries(ownerOf(repository))) {
    const inside = ['exec', '-w', folder, box, 'git', 'config', '--local', `user.${key}`, value];
    if (whyItFailed(await host.execute(inside, { mostSeconds: 120 }))) {
      throw new Error('Could not tell git in the sandbox who owns the project, so the agent was not started.');
    }
  }
}

function newestBase(repository, compared) {
  const ofCopy = activeBase(repository);
  if (ofCopy !== null) return ofCopy;
  return compared.startsWith('origin/') ? repository.commitOf(`refs/remotes/${compared}`) : null;
}

export async function continueTask(api, repository, { task, work }) {
  const { project, base, agent } = task;
  const host = restrictedHost(api, { project, base, agent, personal: personalChoices(repository) });
  await api.verifyTask(host, task);
  connectTask(repository, task);
  await commitAsOwner(host, repository, task);
  const compared = comparedBranch(repository, base);
  const newest = newestBase(repository, compared);
  const hasMoved = newest && newest !== base && isPartOf(repository, base, newest);
  const news = hasMoved ? await bringNewest(host, repository, task, { compared, newest }) : '';
  return launchRegistered(api, repository, host, task, { ...work, task: `${work.task}${news}` });
}
