import { posix } from 'node:path';
import { Repository } from '../git.mjs';
import { fetchBase, fetchFromSandbox } from './fetch.mjs';
import { readTree } from './git-data.mjs';
import { demandGuardedFilesOfMain } from './guarded-files.mjs';
import { lockPath, saveLock } from './lock-file.mjs';
import { nameFirst, runCommand } from './stop.mjs';
import { readAddress, readCommand } from './task.mjs';

const USAGE = 'node checks/gatekeeper/lock.mjs <task> --from <sandbox>/<branch> --tests <file or folder> [--tests ...]';

await runCommand(async () => {
  const options = { from: { type: 'string' }, tests: { type: 'string', multiple: true } };
  const { task, values, refuse } = readCommand(options, USAGE);
  const { from = '', tests: wanted = [] } = { ...values };
  const paths = [wanted].flat().map((path) => posix.normalize(`${path}`.replaceAll('\\', '/')));
  const address = readAddress(from);
  if (!address || paths.length === 0) {
    throw refuse('it needs the sandbox and the branch with the tests, and at least one test.');
  }
  const repository = new Repository(process.cwd());
  const facts = { repository, task };
  const tree = readTree(repository, await fetchFromSandbox(facts, address, 'tests'));
  const tests = paths.map((path) => lockPath(repository, tree, path));
  const base = { ...facts, ...fetchBase(facts) };
  demandGuardedFilesOfMain(base, readTree(repository, base.mainCommit), tree, paths);
  saveLock(repository, task, { ...address, tests });
  const locked = tests.flatMap(({ files }) => files.map(({ path }) => path));
  const message = `The tests of "${task}" are locked: ${nameFirst(locked)}. When the code is ready, run node checks/gatekeeper/judge.mjs ${task}`;
  return { message };
});
