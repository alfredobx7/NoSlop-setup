import { Repository } from '../git.mjs';
import { startAttempt } from './attempts.mjs';
import { runChecks } from './checks.mjs';
import { fetchCommit } from './fetch.mjs';
import { stopGuardedFiles } from './guarded-files.mjs';
import { compareLockedTests } from './locked-tests.mjs';
import { publish } from './publish.mjs';
import { checkPublishBranch } from './publish-branch.mjs';
import { askReviewer } from './review.mjs';
import { runSteps } from './run-steps.mjs';
import { checkShape } from './shape.mjs';
import { runCommand } from './stop.mjs';
import { readCommand } from './task.mjs';

const USAGE = 'node checks/gatekeeper/judge.mjs <task> [--publish]';

const STEPS = [
  { name: 'attempt', run: startAttempt },
  { name: 'fetch', run: fetchCommit },
  { name: 'shape', run: checkShape },
  { name: 'locked tests', run: compareLockedTests },
  { name: 'guarded files', run: stopGuardedFiles },
  { name: 'branch', run: checkPublishBranch, isOnlyToPublish: true },
  { name: 'checks', run: runChecks },
  { name: 'review', run: askReviewer },
  { name: 'publish', run: publish, isOnlyToPublish: true },
];

function readTask(facts) {
  const { task, values } = readCommand({ publish: { type: 'boolean' } }, USAGE);
  const isToBePublished = 'publish' in values;
  Object.assign(facts, { task, isToBePublished });
}

await runCommand(() => runSteps(new Repository(process.cwd()), readTask, STEPS));
