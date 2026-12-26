import { Repository } from '../git.mjs';
import { fetchCommits } from './fetch.mjs';
import { stopGuardedFiles } from './guarded-files.mjs';
import { compareLockedTests } from './locked-tests.mjs';
import { checkShape } from './shape.mjs';
import { NotJudged, runCommand } from './stop.mjs';
import { readCommand } from './task.mjs';

const USAGE = 'node checks/gatekeeper/judge.mjs <task> [--publish]';

await runCommand(async () => {
  const { task, values } = readCommand({ publish: { type: 'boolean' } }, USAGE);
  const { publish = false } = { ...values };
  if (publish) {
    throw new NotJudged('Nothing was started: the gatekeeper cannot publish yet. Leave out --publish.');
  }
  const given = { task, repository: new Repository(process.cwd()) };
  const fetched = { ...given, ...(await fetchCommits(given)) };
  const facts = { ...fetched, ...checkShape(fetched) };
  compareLockedTests(facts);
  stopGuardedFiles(facts);
  throw new NotJudged(
    `The task "${task}" is not approved: its shape, locked tests and guarded files are fine, but the checks have not run yet, because the gatekeeper cannot run them so far. Run the checks and review the commit yourself before you merge it.`,
  );
});
