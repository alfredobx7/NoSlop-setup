import { readFileSync } from 'node:fs';
import { Repository } from '../git.mjs';
import { startAttempt } from './attempts.mjs';
import { runChecks } from './checks.mjs';
import { fetchCommit } from './fetch.mjs';
import { stopGuardedFiles } from './guarded-files.mjs';
import { confirmApproval, keepLocal } from './handoff.mjs';
import { compareLockedTests } from './locked-tests.mjs';
import { publish } from './publish.mjs';
import { checkLocalBranch, checkPublishBranch } from './publish-branch.mjs';
import { demandReadyText } from './request-text.mjs';
import { askReviewer } from './review.mjs';
import { runSteps } from './run-steps.mjs';
import { checkShape } from './shape.mjs';
import { runCommand } from './stop.mjs';
import { readCommand } from './task.mjs';

const USAGE = 'node checks/gatekeeper/judge.mjs <task> [--local | --publish] [--asked <file>]';

const OPTIONS = { publish: { type: 'boolean' }, local: { type: 'boolean' }, asked: { type: 'string' } };

const STEPS = [
  { name: 'attempt', run: startAttempt },
  { name: 'fetch', run: fetchCommit },
  { name: 'shape', run: checkShape },
  { name: 'locked tests', run: compareLockedTests },
  { name: 'guarded files', run: stopGuardedFiles },
  { name: 'text', run: demandReadyText, localOnly: true },
  { name: 'local branch', run: checkLocalBranch, localOnly: true },
  { name: 'branch', run: checkPublishBranch, isOnlyToPublish: true },
  { name: 'checks', run: runChecks },
  { name: 'review', run: askReviewer },
  { name: 'confirm', run: confirmApproval, handoffOnly: true },
  { name: 'local', run: keepLocal, localOnly: true },
  { name: 'publish', run: publish, isOnlyToPublish: true },
];

function readTask(facts) {
  const { task, values, refuse } = readCommand(OPTIONS, USAGE);
  const isToBePublished = 'publish' in values;
  const local = 'local' in values;
  if (local && isToBePublished) throw refuse('Choose either --local or --publish.');
  const asked = values.asked === undefined ? null : readFileSync(values.asked, 'utf8');
  Object.assign(facts, { task, isToBePublished, local, asked });
}

await runCommand(() => runSteps(new Repository(process.cwd()), readTask, STEPS));
