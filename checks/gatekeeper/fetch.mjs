import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { dockerSandboxes } from '../environment/sandbox/running/kinds/docker-sandboxes.mjs';
import { run } from '../process.mjs';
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

async function wake(sandbox) {
  const [program, ...first] = sandboxCommand();
  const limits = { folder: homedir(), mostSeconds: MOST_SECONDS_TO_WAKE };
  const { exitCode, startError, isTooSlow } = await run(program, [...first, 'exec', sandbox, 'true'], limits);
  if (exitCode !== 0) {
    const ending = isTooSlow ? `it took more than ${MOST_SECONDS_TO_WAKE} seconds` : `exit code ${exitCode}`;
    throw new NotJudged(
      `The sandbox "${sandbox}" could not be woken (${startError?.message ?? ending}), so its branch cannot be fetched. Check that ${dockerSandboxes.command} is installed and that the sandbox can start, and run the command again.`,
    );
  }
}

function fetchBranch({ repository, task }, remote, branch, name) {
  const ref = `refs/noslop/gatekeeper/${task}/${name}`;
  const problem = `Git could not fetch the branch "${branch}" from "${remote}": it is missing, damaged or out of reach. Check the git remote and the branch, and make the commit again if git calls it damaged.`;
  const source = `+refs/heads/${branch}:${ref}`;
  readGit(repository, ['fetch', '--quiet', '--no-auto-maintenance', ...LEAVE_NO_TRACE, '--', remote, source], problem);
  return repository.commitOf(ref);
}

export async function fetchFromSandbox(facts, { sandbox, branch }) {
  await wake(sandbox);
  return fetchBranch(facts, `sandbox-${sandbox}`, branch, 'commit');
}

export const fetchMain = (facts) => fetchBranch(facts, 'origin', 'main', 'main');

export async function fetchCommits(facts) {
  const lock = readLock(facts.repository, facts.task);
  return { lock, commit: await fetchFromSandbox(facts, lock), mainCommit: fetchMain(facts) };
}
