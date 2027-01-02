import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { readJson, writeWhole } from '../../templates/shared/checks/files.mjs';
import { readOrForget } from '../flow/record.mjs';
import { nextStep } from '../flow/steps.mjs';
import { placeInUse } from '../project-side/project-side.mjs';
import { guardsInForce } from './guard-files.mjs';
import { projectOf } from './early-lock.mjs';
import { folderOfOwnHooks } from '../project-side/own-hooks.mjs';
import { commandFor, openedFile, rememberThatAgentsWrite, SCRIPTS } from './lock-files.mjs';
import { isOpenAt, MOST_MINUTES } from './may-write-code.mjs';

export { MOST_MINUTES } from './may-write-code.mjs';

const MINUTE = 60_000;
const KNOWS_OPENING = 'may-write-code';

const WHAT_OPENS = `This lets the agents in this folder write code in the project for ${MOST_MINUTES} minutes.
They still cannot run commands, commit, push or change a hook, and the code still has to pass every check before it reaches GitHub.`;

function demandGuard(project) {
  const guards = guardsInForce(project);
  if (guards.length === 0) {
    throw new Error(
      'No agent is locked in this folder, so there is nothing to open. Nobody writes in the locked folder of a local setup by hand.',
    );
  }
  if (!guards.some((text) => text.includes(KNOWS_OPENING))) {
    throw new Error(
      'The lock here is from an earlier version and cannot be opened for writing only. Run flow.mjs status in the folder of the setup, which renews it for a local setup. For shared checks, update them first.',
    );
  }
}

function demandNoStepsHere(project) {
  const setup = placeInUse(project) ? null : readOrForget(project);
  if (setup === null || nextStep(setup) === null) return;
  throw new Error(
    'Nothing was opened. The steps of this setup run in the project folder itself, and could start code that the agent wrote, directly on this computer. Finish the setup first.',
  );
}

function foldersWithHooks(project) {
  return [project.tryGit('config', '--type=path', 'core.hooksPath'), folderOfOwnHooks(project)]
    .filter(Boolean)
    .map((folder) => resolve(project.folder, folder));
}

export async function openAsUser(repository, { ask, show }) {
  const project = projectOf(repository);
  demandGuard(project);
  demandNoStepsHere(project);
  show(WHAT_OPENS);
  const answer = await ask('Write yes to open the lock: ');
  if (answer.trim().toLowerCase() !== 'yes') return 'Nothing was changed. The agents are still locked.';
  const until = Date.now() + MOST_MINUTES * MINUTE;
  rememberThatAgentsWrite(project, until);
  writeWhole(
    openedFile(project),
    `${JSON.stringify({ scripts: SCRIPTS, until, closed: foldersWithHooks(project) }, null, 2)}\n`,
  );
  return `The agents can write code for ${MOST_MINUTES} minutes, until ${new Date(until).toLocaleTimeString()}. Then the lock closes by itself, and what was written stays. Close it earlier with: ${commandFor('lock')}`;
}

export function closeWriting(repository) {
  const file = openedFile(projectOf(repository));
  const wasOpen = existsSync(file) && isOpenAt(readJson(file)?.until, Date.now());
  rmSync(file, { force: true });
  return wasOpen
    ? 'The lock is closed. What was written stays in the project.'
    : 'The lock was already closed. Nothing was changed.';
}
