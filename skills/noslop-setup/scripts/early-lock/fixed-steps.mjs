import '../../templates/shared/checks/installed-programs.mjs';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { isAgentSession } from '../../templates/shared/checks/hooks/agent-session.mjs';
import { isChosen } from '../../templates/shared/checks/hooks/chosen.mjs';
import { SETTINGS_FILE } from '../../templates/shared/checks/settings.mjs';
import { readStarted } from '../flow/change.mjs';
import { isMainBranch } from '../flow/protected-main.mjs';
import { lastLines, runCommand } from '../flow/run-command.mjs';
import { nextStep } from '../flow/steps.mjs';
import { hasOtherHooks } from '../project-side/project-hooks.mjs';
import { COMMITTED, demandClosedRun, demandLock, IN_FOLDER } from './early-lock.mjs';
import { commandFor } from './lock-files.mjs';

const SETUP_BRANCH = 'setup';
const AGENTS = ['claude', 'codex'];
const NAME = /^[a-z0-9][a-z0-9-]{0,59}$/;
const NO_GITHUB = 'github.com,**.github.com,**.githubusercontent.com';

const check = (repository, ...names) => [process.execPath, [join(repository.folder, 'checks', ...names)]];

function freeBranch(repository, number = 1) {
  const name = number === 1 ? SETUP_BRANCH : `${SETUP_BRANCH}-${number}`;
  return repository.commitOf(`refs/heads/${name}`) ? freeBranch(repository, number + 1) : name;
}

function branchCommands(repository, _values, { draft }) {
  if (draft) throw new Error('The copy already has the branch setup/noslop. Use that one.');
  return [['git', ['switch', '--create', freeBranch(repository)]]];
}

const needsReview = (repository, { records }) =>
  records.consent?.hooks?.includes('review') ||
  (existsSync(join(repository.folder, SETTINGS_FILE)) && isChosen(repository, 'review'));

function demandUserForReview(repository, text, setup) {
  if (!isAgentSession() || !needsReview(repository, setup)) return;
  throw new Error(
    `Nothing was changed. The user chose the hook review, so an agent cannot commit the setup itself. Show the user what is in it, and ask the user to run this in an own terminal, in ${repository.folder}: ${commandFor('do commit')} --text "${text}"`,
  );
}

function commitCommands(repository, { text }, setup) {
  const { draft, mainBranch } = setup;
  if (!text?.trim()) throw new Error('Give the message of the commit with --text.');
  const { branch } = repository;
  if (branch === 'no branch' || isMainBranch(branch, mainBranch)) {
    throw new Error(`Nothing was committed, because this is ${branch}. Make a branch first: flow.mjs do branch`);
  }
  demandUserForReview(repository, text.trim(), setup);
  return [
    ...(draft ? [['git', ['reset', '--soft', 'refs/heads/main']]] : []),
    ['git', ['add', '--all']],
    ['git', ['commit', `--message=${text.trim()}`]],
  ];
}

function reviewerCommands(_repository, { reviewer, agents }) {
  if (!NAME.test(reviewer ?? '')) throw new Error('Name the sandbox of the reviewer with --reviewer <small letters>.');
  if (!AGENTS.includes(agents)) throw new Error(`Choose who reviews with --agents ${AGENTS.join(' or ')}.`);
  return [['sbx', ['create', '--clone', '--deny-network', NO_GITHUB, '--name', reviewer, agents, '.']]];
}

const STEPS = {
  branch: { demand: demandLock, commands: branchCommands },
  hooks: { demand: demandClosedRun, commands: (repository) => [check(repository, 'hooks', 'turn-on.mjs')] },
  commit: { demand: (repository) => demandClosedRun(repository, [IN_FOLDER]), commands: commitCommands },
  check: {
    demand: (repository) => demandClosedRun(repository, [COMMITTED, IN_FOLDER]),
    commands: (repository) => [check(repository, 'check.mjs')],
  },
  reviewer: { demand: demandClosedRun, commands: reviewerCommands },
};

const STARTS_HOOKS = ['branch', 'commit'];

function demandOnlyOurHooks(repository, name, { text }) {
  if (!STARTS_HOOKS.includes(name) || !isAgentSession() || !hasOtherHooks(repository)) return;
  const words = text ? ` --text "${text.trim()}"` : '';
  throw new Error(
    `Nothing was changed. This project has git hooks of its own, and they run code of the project directly on this computer. Ask the user to run this in an own terminal, in ${repository.folder}: ${commandFor(`do ${name}`)}${words}`,
  );
}

export function doFixedStep(repository, name, values) {
  if (!Object.hasOwn(STEPS, name ?? '')) throw new Error(`Choose one of: ${Object.keys(STEPS).join(', ')}.`);
  const { demand, commands } = STEPS[name];
  demand(repository);
  demandOnlyOurHooks(repository, name, values);
  const setup = readStarted(repository);
  if (nextStep(setup) === null) throw new Error('The setup is ready, so its fixed steps no longer run.');
  const outputs = commands(repository, values, setup).map(([program, args]) => {
    const { isGreen, output } = runCommand(program, args, { folder: repository.folder });
    if (!isGreen) throw new Error(`The step ${name} stopped.\n${lastLines(output)}`);
    return lastLines(output);
  });
  return outputs.filter(Boolean).join('\n') || `The step ${name} is done.`;
}
