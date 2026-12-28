import { parseArgs } from 'node:util';
import { Repository } from './git.mjs';
import { isReviewed, saveReview } from './hooks/reviews.mjs';
import { stagedTree } from './staged-tree.mjs';

const HELP = `Usage: node checks/review.mjs [--approve "<what was looked at, and what is left>"]

A commit from an agent needs a review by another agent, of exactly what is staged.

  (nothing)         Say if the staged change is reviewed, and what the reviewer should do.
  --approve <text>  The reviewer saves that nothing is left to fix. A change after that needs a new review.`;

const BRIEF = `The staged change is not reviewed yet. Start a separate agent with fresh context, and give it this:

  Review the change in FOLDER. See it with: git diff --cached. Do not edit anything.
  Look for bugs and unhandled cases, security holes and leaked secrets, breaks of the rules in AGENTS.md, and missing or weak tests.
  Report what has to be fixed, with file and line. When nothing has to be fixed, run this in the same folder:
  node checks/review.mjs --approve "<what you looked at, and smaller remarks>"

Fix what it finds, stage the fix, and let a new agent review it. If you cannot start another agent, ask the user to review.`;

function main() {
  const { values } = parseArgs({ options: { approve: { type: 'string' }, help: { type: 'boolean', short: 'h' } } });
  if (values.help) {
    console.log(HELP);
    return 0;
  }
  const repository = new Repository(process.cwd(), process.env.GIT_INDEX_FILE);
  const tree = stagedTree(repository);
  if (values.approve === undefined) {
    const isDone = isReviewed(repository, tree);
    console.log(isDone ? 'The staged change is reviewed.' : BRIEF.replace('FOLDER', repository.folder));
    return isDone ? 0 : 1;
  }
  if (values.approve.trim() === '') {
    throw new Error('Say what was looked at: node checks/review.mjs --approve "<text>"');
  }
  saveReview(repository, tree, values.approve.trim());
  console.log('Saved. This exact change can be committed.');
  return 0;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
