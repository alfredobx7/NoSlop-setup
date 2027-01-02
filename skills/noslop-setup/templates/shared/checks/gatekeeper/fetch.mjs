import { verifyRegistered } from '../agents/registered.mjs';
import { sbx } from '../agents/sandbox.mjs';
import { Stop } from '../agents/stop.mjs';
import { dockerSandboxes } from '../environment/sandbox/running/kinds/docker-sandboxes.mjs';
import { activeBase } from '../agents/activation.mjs';
import { readBaseSettings } from './base-settings.mjs';
import { readGit } from './git-data.mjs';
import { readLock } from './lock-file.mjs';
import { NotJudged } from './stop.mjs';

const MOST_SECONDS_TO_WAKE = 120;
const LEAVE_NO_TRACE = '--no-tags --no-prune --no-recurse-submodules --no-write-fetch-head --refmap='.split(' ');

async function wake(sandbox, signal) {
  const limits = { mostSeconds: MOST_SECONDS_TO_WAKE, signal };
  const { exitCode, startError, isTooSlow } = await sbx(['exec', sandbox, 'true'], limits);
  if (exitCode !== 0) {
    const ending = isTooSlow ? `it took more than ${MOST_SECONDS_TO_WAKE} seconds` : `exit code ${exitCode}`;
    throw new NotJudged(
      `The sandbox "${sandbox}" could not be woken (${startError?.message ?? ending}), so its branch cannot be fetched. Check that ${dockerSandboxes.command} is installed and that the sandbox can start, and run the command again.`,
    );
  }
}

function demandRemote(repository, remote, advice) {
  if (!repository.tryGit('config', '--get-all', `remote.${remote}.url`)) {
    throw new NotJudged(
      `Nothing was fetched: this project has no git remote "${remote}", and git would read the name as a folder. ${advice}`,
    );
  }
}

function fetchRef({ repository, task }, remote, source, name) {
  const ref = `refs/noslop/gatekeeper/${task}/${name}`;
  const problem = `Git could not fetch "${source}" from "${remote}": it is missing, damaged or out of reach. Check the git remote and the branch, and make the commit again if git calls it damaged.`;
  const refs = `+${source}:${ref}`;
  readGit(repository, ['fetch', '--quiet', '--no-auto-maintenance', ...LEAVE_NO_TRACE, '--', remote, refs], problem);
  return repository.commitOf(ref);
}

export function fetchPublished(facts, branch) {
  demandRemote(facts.repository, 'origin', 'Add the remote with git remote add origin <address>.');
  const source = `refs/heads/${branch}`;
  const problem = 'Git could not ask "origin" about the branch. Check the connection and the git remote.';
  const found = readGit(facts.repository, ['ls-remote', '--', 'origin', source], problem).toString();
  return found.trim() === '' ? null : fetchRef(facts, 'origin', source, 'published');
}

function fetchFromOrigin(facts, source) {
  demandRemote(facts.repository, 'origin', 'Correct the name, or add the remote with git remote add origin <address>.');
  return fetchRef(facts, 'origin', source, 'main');
}

function commitHandedIn({ repository, task }, commit) {
  if (repository.commitOf(`refs/noslop/hand-in/${task}`) === commit) return commit;
  throw new NotJudged(`The change "${task}" was handed in again, or is not saved any more. Hand it in again.`);
}

export async function fetchFromSandbox(facts, { sandbox, branch, handIn }, name) {
  if (handIn !== undefined) return commitHandedIn(facts, handIn);
  const remote = `sandbox-${sandbox}`;
  let verified;
  try {
    verified = await verifyRegistered(facts.repository, sandbox);
  } catch (error) {
    const reason = error instanceof Stop ? error.message : 'Check setup and the sandbox identity.';
    throw new NotJudged(`Gatekeeper requires a verified registered private task. ${reason}`);
  }
  if (!verified) await wake(sandbox, facts.signal);
  demandRemote(
    facts.repository,
    remote,
    'Correct the name of the sandbox. Docker Sandboxes makes this remote itself, but only for a sandbox that has its own copy of the project.',
  );
  return fetchRef(facts, remote, `refs/heads/${branch}`, name);
}

export function fetchBase(facts) {
  const { repository } = facts;
  const pinned = activeBase(repository, true);
  if (pinned) {
    const base = readBaseSettings(repository, pinned);
    if (facts.isToBePublished || !base.reviewer || base.baseBranch !== 'main')
      throw new NotJudged('Private setup requires a reviewer and only allows local handoff.');
    return { ...base, mainCommit: pinned, isCopy: true };
  }
  const { baseBranch } = readBaseSettings(repository, fetchFromOrigin(facts, 'HEAD'));
  const mainCommit = fetchFromOrigin(facts, `refs/heads/${baseBranch}`);
  const base = readBaseSettings(repository, mainCommit);
  if (base.baseBranch !== baseBranch) {
    throw new NotJudged(
      `Nothing was judged: the settings on origin/${baseBranch} name another "base", origin/${base.baseBranch}. A person makes "base" the same on both.`,
    );
  }
  return { ...base, mainCommit };
}

export async function fetchCommit(facts) {
  const lock = readLock(facts.repository, facts.task);
  return { lock, commit: await fetchFromSandbox(facts, lock, 'commit') };
}
