import { Repository } from '../git.mjs';
import { startRound } from './attempts.mjs';
import { runCommand } from './stop.mjs';
import { readCommand } from './task.mjs';

const USAGE = 'node checks/gatekeeper/new-round.mjs <task>';

await runCommand(() => {
  const { task } = readCommand({}, USAGE);
  return startRound({
    repository: new Repository(process.cwd()),
    task,
    attempt: null,
    commit: null,
    started: new Date().toISOString(),
    step: 'new round',
    seconds: {},
  });
});
