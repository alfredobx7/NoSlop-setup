import { Repository } from '../git.mjs';
import { runChecks } from './checks.mjs';
import { fetchBase, fetchPublished } from './fetch.mjs';
import { isInside, readGit, readTree } from './git-data.mjs';
import { isGuarded } from './guarded-files.mjs';
import { readLock } from './lock-file.mjs';
import { readLogLines } from './log-line.mjs';
import { checkPaths } from './shape.mjs';
import { NotJudged, nameFirst, runCommand, Stop } from './stop.mjs';
import { readCommand } from './task.mjs';
import { programsOfTheTests } from './test-programs.mjs';

const USAGE = 'node checks/gatekeeper/recheck.mjs <task>';
const COLLISION = 1;
const WHAT_TO_DO =
  'Otherwise, do not merge it like this. The user decides: correct the branch, or close the pull request and give the task again with a new name.';

function mergeWithMain({ repository, mainCommit, published }) {
  try {
    return repository.git('merge-tree', '--write-tree', '--no-messages', mainCommit, published);
  } catch (error) {
    if (error.status !== COLLISION) {
      throw new NotJudged(
        'Git could not try the merge. It needs git 2.38 or newer. Look at the output.',
        error.message,
      );
    }
    throw new Stop(
      `It changes the same lines as something in main. If it is merged already, nothing is wrong. ${WHAT_TO_DO}`,
    );
  }
}

function demandProgramsOfMain(facts, changed) {
  const { repository, mainCommit, lock } = facts;
  const mainTree = readTree(repository, mainCommit);
  const isProgram = programsOfTheTests(facts, mainTree);
  const isLocked = (path) => lock.tests.some((wanted) => isInside(path, wanted.path));
  const guarded = changed.filter((path) => isGuarded(path) || (isProgram(path) && !isLocked(path)));
  if (guarded.length > 0) {
    throw new NotJudged(
      `The pull request was not checked again, because it changes protected files (${nameFirst(guarded)}), and such a change is never run with the checks of this computer. Look at the checks on GitHub before you merge it.`,
    );
  }
}

function commitOnMain({ repository, mainCommit, published }, tree) {
  const message = repository.git('log', '-1', '--no-show-signature', '--format=%B', published);
  const args = ['commit-tree', '--no-gpg-sign', tree, '-p', mainCommit, '-m', message];
  return readGit(repository, args, 'Git could not put the change on the newest main. Look at the output.')
    .toString()
    .trim();
}

function demandApprovedCommit({ repository, task, published }) {
  const approved = readLogLines(repository).findLast((line) => line?.task === task && line.result === 'approved');
  if (approved?.commit !== published) {
    throw new Stop(
      `The branch on GitHub has another commit (${published}) than the one that was approved (${approved?.commit ?? 'none'}). Nobody has judged it, so do not merge it. The user finds out who changed it.`,
    );
  }
}

async function recheck(given) {
  const facts = { ...given, lock: readLock(given.repository, given.task) };
  Object.assign(facts, fetchBase(facts));
  const { repository, task, mainCommit, lock } = facts;
  facts.published = fetchPublished(facts, lock.branch);
  if (facts.published === null) {
    return { result: 'closed', message: `CLOSED  The branch of ${task} is gone from GitHub: merged, or closed.` };
  }
  demandApprovedCommit(facts);
  const isIn = (one, other) => repository.tryGit('merge-base', '--is-ancestor', one, other) !== null;
  if (isIn(facts.published, mainCommit)) return { result: 'merged', message: `MERGED  ${task} is in main.` };
  const tree = mergeWithMain(facts);
  if (tree === repository.git('rev-parse', `${mainCommit}^{tree}`)) {
    return { result: 'merged', message: `MERGED  Everything in ${task} is in main.` };
  }
  const ready = { result: 'ready', message: `READY  ${task} works with the newest main.` };
  if (isIn(mainCommit, facts.published)) return ready;
  const merged = { ...facts, rules: [], commit: commitOnMain(facts, tree) };
  demandProgramsOfMain(merged, checkPaths(merged).changes);
  await runChecks(merged);
  return ready;
}

await runCommand(() => {
  const { task } = readCommand({}, USAGE);
  return recheck({ repository: new Repository(process.cwd()), task, signal: new AbortController().signal });
});
