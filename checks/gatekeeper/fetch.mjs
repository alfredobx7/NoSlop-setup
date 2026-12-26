import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { dockerSandboxes } from '../environment/sandbox/running/kinds/docker-sandboxes.mjs';
import { run } from '../process.mjs';
import { readBaseSettings } from './base-settings.mjs';
import { readGit } from './git-data.mjs';
import { readLock } from './lock-file.mjs';
import { NotJudged } from './stop.mjs';

const MOST_SECONDS_TO_WAKE = 120;
const LEAVE_NO_TRACE = '--no-tags --no-prune --no-recurse-submodules --no-write-fetch-head --refmap='.split(' ');
const INSTALLED = join(homedir(), dockerSandboxes.placeInHome);

const sandboxCommand = () =>
  process.env.NOSLOP_SBX
    ? JSON.parse(process.env.NOSLOP_SBX)
    : [existsSync(INSTALLED) ? INSTALLED : dockerSandboxes.command];

async function wake(sandbox, signal) {
  const [program, ...first] = sandboxCommand();
  const limits = { folder: homedir(), mostSeconds: MOST_SECONDS_TO_WAKE, signal };
  const { exitCode, startError, isTooSlow } = await run(program, [...first, 'exec', sandbox, 'true'], limits);
  if (exitCode !== 0) {
    const ending = isTooSlow ? `it took more than ${MOST_SECONDS_TO_WAKE} seconds` : `exit code ${exitCode}`;
    throw new NotJudged(
      `The sandbox "${sandbox}" could not be woken (${startError?.message ?? ending}), so its branch cannot be fetched. Check that ${dockerSandboxes.command} is installed and that the sandbox can start, and run the command again.`,
    );
  }
}

function demandRemote(repository, remote) {
  if (!repository.tryGit('config', '--get-all', `remote.${remote}.url`)) {
    throw new NotJudged(
      `Nothing was fetched: this project has no git remote "${remote}", and git would read the name as a folder. Correct the name, or add the remote with git remote add ${remote} <address>.`,
    );
  }
}

function fetchRef({ repository, task }, remote, source, name) {
  demandRemote(repository, remote);
  const ref = `refs/noslop/gatekeeper/${task}/${name}`;
  const problem = `Git could not fetch "${source}" from "${remote}": it is missing, damaged or out of reach. Check the git remote and the branch, and make the commit again if git calls it damaged.`;
  const refs = `+${source}:${ref}`;
  readGit(repository, ['fetch', '--quiet', '--no-auto-maintenance', ...LEAVE_NO_TRACE, '--', remote, refs], problem);
  return repository.commitOf(ref);
}

export async function fetchFromSandbox(facts, { sandbox, branch }) {
  const remote = `sandbox-${sandbox}`;
  demandRemote(facts.repository, remote);
  await wake(sandbox, facts.signal);
  return fetchRef(facts, remote, `refs/heads/${branch}`, 'commit');
}

export function fetchBase(facts) {
  const { repository } = facts;
  const { baseBranch } = readBaseSettings(repository, fetchRef(facts, 'origin', 'HEAD', 'main'));
  const mainCommit = fetchRef(facts, 'origin', `refs/heads/${baseBranch}`, 'main');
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
  return { lock, commit: await fetchFromSandbox(facts, lock) };
}
