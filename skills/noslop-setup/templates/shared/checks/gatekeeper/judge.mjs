import { Repository } from '../git.mjs';
import { startAttempt } from './attempts.mjs';
import { runChecks } from './checks.mjs';
import { fetchCommit } from './fetch.mjs';
import { stopGuardedFiles } from './guarded-files.mjs';
import { confirmApproval, keepLocal } from './handoff.mjs';
import { compareLockedTests } from './locked-tests.mjs';
import { publish } from './publish.mjs';
import { checkLocalBranch, checkPublishBranch } from './publish-branch.mjs';
import { askReviewer } from './review.mjs';
import { runSteps } from './run-steps.mjs';
import { checkShape } from './shape.mjs';
import { runCommand } from './stop.mjs';
import { readCommand } from './task.mjs';

const USAGE = 'node checks/gatekeeper/judge.mjs <task> [--local | --publish]';

const STEPS = [
  { name: 'attempt', run: startAttempt },
  { name: 'fetch', run: fetchCommit },
  { name: 'shape', run: checkShape },
  { name: 'locked tests', run: compareLockedTests },
  { name: 'guarded files', run: stopGuardedFiles },
  { name: 'local branch', run: checkLocalBranch, localOnly: true },
  { name: 'branch', run: checkPublishBranch, isOnlyToPublish: true },
  { name: 'checks', run: runChecks },
  { name: 'review', run: askReviewer },
  { name: 'confirm', run: confirmApproval, handoffOnly: true },
  { name: 'local', run: keepLocal, localOnly: true },
  { name: 'publish', run: publish, isOnlyToPublish: true },
];

function readTask(facts) {
  const { task, values, refuse } = readCommand({ publish: { type: 'boolean' }, local: { type: 'boolean' } }, USAGE);
  const isToBePublished = 'publish' in values;
  const local = 'local' in values;
  if (local && isToBePublished) throw refuse('Choose either --local or --publish.');
  Object.assign(facts, { task, isToBePublished, local });
}

await runCommand(() => runSteps(new Repository(process.cwd()), readTask, STEPS));
