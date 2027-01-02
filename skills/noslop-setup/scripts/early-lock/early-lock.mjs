import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Repository } from '../../templates/shared/checks/git.mjs';
import { isAgentSession } from '../../templates/shared/checks/hooks/agent-session.mjs';
import { settingsFor } from '../../templates/shared/checks/settings-for.mjs';
import { SETTINGS_FILE } from '../../templates/shared/checks/settings.mjs';
import { readOrForget } from '../flow/record.mjs';
import { nextStep } from '../flow/steps.mjs';
import { guardFromTheStart, guardPaths, settleHooks, takeAwayOurGuards } from '../project-side/project-hooks.mjs';
import { connectProject, placeInUse, whereItIs, worksInProject } from '../project-side/project-side.mjs';
import { addGuards, showAllButGuards, takeAwayGuards } from './guard-files.mjs';
import {
  commandFor,
  haveAgentsWritten,
  isSeenToWork,
  readLock,
  removeLock,
  saveLock,
  TRY_LOCK,
} from './lock-files.mjs';

const isProtected = (setup) => ['gatekeeper', 'sandbox'].includes(setup?.records.consent?.agentMode);
const isReady = (setup) => isProtected(setup) && nextStep(setup) === null;
const REMOVE_LOCK = commandFor('remove-lock');

export const WITHOUT_LOCK = `If this client cannot be locked, for example because the project shares its hooks in git, or if the user does every step alone, the user goes on with this in an own terminal: ${REMOVE_LOCK}`;

export function projectOf(repository) {
  const source = readOrForget(repository)?.draft?.source;
  return source && existsSync(source) ? new Repository(source) : repository;
}

const copyOf = (lock) => (lock.copy && existsSync(lock.copy) ? new Repository(lock.copy) : null);

export function demandMainFolder({ folder }) {
  if (statSync(join(folder, '.git')).isDirectory()) return;
  throw new Error(
    'This is a linked worktree, where the agent cannot be locked. Start in the main folder of the project.',
  );
}

export function lockAgents(repository, { copy, waitsForProject }, { where, draft } = {}) {
  saveLock(repository, { waitsForProject, ...(copy ? { copy } : {}) });
  if (copy) saveLock(new Repository(copy), { waitsForProject });
  const shared = addGuards(repository);
  const unguarded = where ? guardFromTheStart(repository, { isLocal: Boolean(draft) }) : [];
  return [
    ...unguarded,
    'The agent in chat is locked now. It can read, search the web and run only the steps of this setup.',
    ...shared.map(
      (name) =>
        `The hooks of ${name} are in git here, so they were not changed and ${name} is not locked. Tell the user.`,
    ),
    `See that the lock works before the next step. Run exactly this, and expect it to be refused:\n${TRY_LOCK}`,
  ].join('\n');
}

export function demandPersonAfterOpening(project) {
  if (!isAgentSession() || !haveAgentsWritten(project)) return;
  throw new Error(
    `Nothing was done. Agents could write code in this project while the lock was open, and the steps in the project folder could start that code directly on this computer. Ask the user to look at the code and to run this command in an own terminal, in ${project.folder}. This stays so for the project folder, also when the lock is closed. With personal the steps run in a copy, and the agent can go on there.`,
  );
}

export function demandLock(repository) {
  const project = projectOf(repository);
  if (project === repository) demandPersonAfterOpening(project);
  if (readLock(project) === null) return;
  if (!isSeenToWork(project)) {
    throw new Error(
      `The setup does not go on before the lock of the agent is seen to work. Run exactly this, and expect it to be refused: ${TRY_LOCK}\n${WITHOUT_LOCK}`,
    );
  }
  const setup = readOrForget(repository);
  const place = setup?.draft ? null : placeInUse(project);
  if (place) throw new Error(whereItIs(place));
  if (setup?.records.consent && !isProtected(setup)) {
    throw new Error(
      `The user chose no agent, so the code of the project runs directly on the computer. Only the user can open the lock for that. Ask the user to run this in an own terminal, in ${project.folder}: ${REMOVE_LOCK}`,
    );
  }
}

export const COMMITTED = 'full';
export const IN_FOLDER = 'fast';

const hasSettings = (repository, mode) =>
  mode === COMMITTED
    ? repository.read('HEAD', SETTINGS_FILE) !== null
    : existsSync(join(repository.folder, SETTINGS_FILE));

export function demandClosedRun(repository, modes = []) {
  demandLock(repository);
  if (readLock(projectOf(repository)) === null) return;
  const consent = readOrForget(repository)?.records.consent;
  if (!consent) {
    throw new Error(
      'Nothing ran, because the user has not said yes to a sandbox yet. Go through the steps until consent is done: node flow.mjs status',
    );
  }
  const program = modes
    .filter((mode) => hasSettings(repository, mode))
    .map((mode) => settingsFor(repository, mode).sandbox?.program ?? 'none')
    .find((one) => one !== consent.sandbox);
  if (program === undefined) return;
  throw new Error(
    `Nothing ran. The user chose ${consent.sandbox} for the tests, but the settings in force say ${program}, so code could run directly on the computer. Correct it with: flow.mjs sandbox --use ${consent.sandbox} --answer "<words>"`,
  );
}

function open(project, lock) {
  const copy = copyOf(lock);
  for (const place of copy ? [project, copy] : [project]) removeLock(place);
  takeAwayGuards(project);
}

function connectWhenReady(project) {
  const copy = placeInUse(project)?.copy;
  const setup = copy && existsSync(copy) ? readOrForget(new Repository(copy)) : null;
  if (isReady(setup) && worksInProject(setup)) connectProject(project, setup);
}

function settleWhenReady(project, repository) {
  const setup = readOrForget(repository);
  if (setup === null || nextStep(setup) !== null) return;
  if (!setup.draft) {
    if (!placeInUse(project)) takeAwayOurGuards(project);
  } else if (placeInUse(project)?.copy === setup.draft.folder) {
    for (const message of settleHooks(project, setup.records.consent?.hooks)) console.log(message);
  }
}

export function openWhenReady(repository) {
  const project = projectOf(repository);
  connectWhenReady(project);
  settleWhenReady(project, repository);
  const lock = readLock(project);
  if (lock === null) return;
  const copy = copyOf(lock);
  const places = [...(lock.waitsForProject ? [project] : []), ...(copy ? [copy] : [])];
  if (places.length > 0 && places.every((place) => isReady(readOrForget(place)))) {
    open(project, lock);
  }
}

export function endLock(repository) {
  const project = projectOf(repository);
  const lock = readLock(project);
  if (lock === null) throw new Error('No setup holds a lock here, so nothing was changed.');
  open(project, lock);
  return `The lock of the setup is gone. Agents in this folder can write files and run commands on this computer, unless an earlier setup that is ready guards it. The git hooks in .git/hooks stay, and stop a push that the gatekeeper did not approve. If NoSlop is not wanted here any more, the user deletes these files: ${guardPaths(project).filter(existsSync).join(', ') || 'none'}`;
}

export async function endLockAsUser(repository, { ask, show }) {
  show(
    `This takes the lock away. The agents in this folder can then run any command on this computer, and could also turn off the git hooks. To let them only write code for a while, use this instead: ${commandFor('unlock')}`,
  );
  const answer = await ask('Write yes to take the lock away: ');
  return answer.trim().toLowerCase() === 'yes'
    ? endLock(repository)
    : 'Nothing was changed. The agents are still locked.';
}

export function keepGuardsOutOfGit(repository) {
  const isShared = readOrForget(repository)?.records.consent?.choices !== 'personal';
  if (isShared && readLock(repository) !== null) showAllButGuards(repository);
}

export const lockNote = (repository) => {
  const setup = readOrForget(repository);
  const isHeld = setup !== null && nextStep(setup) === null && readLock(projectOf(repository)) !== null;
  return isHeld && !isProtected(setup)
    ? `\nThe agent in chat is still locked. The user opens it in an own terminal with: ${REMOVE_LOCK}`
    : '';
};
