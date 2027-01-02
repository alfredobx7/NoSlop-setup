import { join } from 'node:path';
import { isOnlyText, TEXT_FROM } from '../only-text/only-text.mjs';
import { run } from '../process.mjs';
import { hasReceipt } from '../receipt.mjs';
import { outputOf } from '../results.mjs';
import { PERSONAL_FILE, personalFingerprint } from '../personal-settings.mjs';
import { SETTINGS_FILE } from '../settings.mjs';
import { readGit } from './git-data.mjs';
import { commitWithRulesOfMain } from './protected-files.mjs';
import { nameFirst, NotJudged, Stop } from './stop.mjs';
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

async function judgeCommit(facts, commit, whyRed) {
  const { repository, signal } = facts;
  const onlyText = isOnlyText(repository, facts.mainCommit, commit) ? { [TEXT_FROM]: facts.mainCommit } : {};
  const result = await withWorktree({ ...facts, commit }, ({ folder, variables }) => {
    facts.isBeingJudged = true;
    return run(process.execPath, [CHECK], { folder, variables: { ...variables, ...onlyText }, signal });
  });
  const { exitCode, startError, stdout } = result;
  if (exitCode === 1 && IS_RED.test(stdout) && FOUND_A_PROBLEM.test(stdout)) {
    throw new Stop(whyRed, outputOf(result));
  }
  if (exitCode !== 0 || !IS_GREEN.test(stdout) || !hasReceipt(repository, commit)) {
    throw new NotJudged(
      `The checks could not judge the commit (${startError?.message ?? `exit code ${exitCode}`}). Correct what the output says on this computer, and run the command again.`,
      outputOf(result),
    );
  }
}

export async function runChecks(facts) {
  const { repository, commit, mainCommit, settings, rules } = facts;
  if (!settings.sandbox) {
    throw new NotJudged(
      `The checks did not run: ${SETTINGS_FILE} on ${settings.base} has no "sandbox" for the tests, and code of an agent never runs directly on the computer. A person chooses a sandbox first, there or in ${PERSONAL_FILE} in the git folder.`,
    );
  }
  demandChecksThatKnowPersonalChoices(facts);
  const problem = `Git could not move ${settings.base} to the newest commit. Look at the output, and run the command again.`;
  readGit(repository, ['update-ref', '--no-deref', `refs/remotes/${settings.base}`, mainCommit], problem);
  if (rules.length > 0) {
    const whyRed = `The commit is stopped: without its changes to the protected files (${nameFirst(rules)}), the checks are red. Code is judged with the settings and packages that are on ${settings.base} today. Correct the code. If it needs the protected files, such as a new package, leave the code out: first they are a task of their own, and the user merges it.`;
    await judgeCommit(facts, await commitWithRulesOfMain(facts), whyRed);
  }
  await judgeCommit(facts, commit, 'The commit is stopped: its checks are red. Correct the code, not the checks.');
  return { isBeingJudged: false };
}
