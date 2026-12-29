import { join } from 'node:path';
import { run } from '../process.mjs';
import { hasReceipt } from '../receipt.mjs';
import { outputOf } from '../results.mjs';
import { PERSONAL_FILE, personalFingerprint } from '../personal-settings.mjs';
import { SETTINGS_FILE } from '../settings.mjs';
import { readGit } from './git-data.mjs';
import { NotJudged, Stop } from './stop.mjs';
import { withWorktree } from './worktree.mjs';

const CHECK = join('checks', 'check.mjs');
const READS_PERSONAL_CHOICES = 'checks/personal-settings.mjs';
const IS_GREEN = /^GREEN {2}/;
const IS_RED = /^RED {2}/;
const FOUND_A_PROBLEM = /^ {2}\S.*STOPPED {2}(?!could not run)/m;

function demandChecksThatKnowPersonalChoices({ repository, commit }) {
  if (personalFingerprint(repository) !== null && repository.read(commit, READS_PERSONAL_CHOICES) === null) {
    throw new NotJudged(
      `Nothing ran: the checks in the commit are older than personal choices, so they would not see ${PERSONAL_FILE} and could run the code directly on the computer. A person updates the checks on the main branch first.`,
    );
  }
}

export async function runChecks(facts) {
  const { repository, commit, mainCommit, settings, signal } = facts;
  if (!settings.sandbox) {
    throw new NotJudged(
      `The checks did not run: ${SETTINGS_FILE} on ${settings.base} has no "sandbox" for the tests, and code of an agent never runs directly on the computer. A person chooses a sandbox first, there or in ${PERSONAL_FILE} in the git folder.`,
    );
  }
  demandChecksThatKnowPersonalChoices(facts);
  const problem = `Git could not move ${settings.base} to the newest commit. Look at the output, and run the command again.`;
  readGit(repository, ['update-ref', '--no-deref', `refs/remotes/${settings.base}`, mainCommit], problem);
  const result = await withWorktree(facts, (place) => {
    facts.isBeingJudged = true;
    return run(process.execPath, [CHECK], { ...place, signal });
  });
  const { exitCode, startError, stdout } = result;
  if (exitCode === 1 && IS_RED.test(stdout) && FOUND_A_PROBLEM.test(stdout)) {
    throw new Stop('The commit is stopped: its checks are red. Correct the code, not the checks.', outputOf(result));
  }
  if (exitCode !== 0 || !IS_GREEN.test(stdout) || !hasReceipt(repository, commit)) {
    throw new NotJudged(
      `The checks could not judge the commit (${startError?.message ?? `exit code ${exitCode}`}). Correct what the output says on this computer, and run the command again.`,
      outputOf(result),
    );
  }
  return { isBeingJudged: false };
}
