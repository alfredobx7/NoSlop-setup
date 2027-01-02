import '../templates/shared/checks/installed-programs.mjs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { withPerson } from '../templates/shared/checks/gatekeeper/approve-files.mjs';
import { runCommand } from '../templates/shared/checks/gatekeeper/stop.mjs';
import { readCommand } from '../templates/shared/checks/gatekeeper/task.mjs';
import { Repository } from '../templates/shared/checks/git.mjs';
import { approveRules } from './change-rules/approve.mjs';

const PROGRAMS = [['hooks', 'turn-on.mjs'], ['check.mjs']];

function checkWith({ folder }) {
  for (const program of PROGRAMS) {
    const args = [join(folder, 'checks', ...program)];
    const { status } = spawnSync(process.execPath, args, { cwd: folder, stdio: 'inherit' });
    if (status !== 0) throw new Error(`checks/${program.join('/')} was not green.`);
  }
}

await runCommand(async () => {
  const { task: name } = readCommand({}, 'node approve-rules.mjs <name of the proposal>');
  const repository = new Repository(process.cwd());
  const message = await withPerson((person) =>
    approveRules(repository, name, { ...person, check: () => checkWith(repository) }),
  );
  return { message };
});
