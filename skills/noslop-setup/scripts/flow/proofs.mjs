import { activationProblem } from './placement.mjs';
import { problemWithMode } from './agent-mode.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { hasReceipt } from '../../templates/shared/checks/receipt.mjs';
import { PERSONAL_PLACE, settingsWithPersonal } from '../../templates/shared/checks/personal-settings.mjs';
import { SETTINGS_FILE } from '../../templates/shared/checks/settings.mjs';
import { AGENT, GIT, hooksIn } from '../../templates/shared/checks/hooks/catalog.mjs';
import { areGitHooksOn } from '../../templates/shared/checks/hooks/git-hooks-on.mjs';
import { agentHookFiles, isPersonal } from '../personal-choices.mjs';
import { CHECKS, filesInChecks } from '../update/check-files.mjs';
import { readList } from '../update/installed-files.mjs';
import { isMainBranch, proveMainIsProtected } from './protected-main.mjs';
import { NO_SANDBOX } from '../sandbox-choice.mjs';
import { chosenHooks, chosenSandbox, stepsFor } from './steps.mjs';
import { tryEveryTool } from './trial.mjs';

const MOST_SHOWN = 5;
const SANDBOX = `${CHECKS}/sandbox/commands.mjs`;
const RUN_COMMANDS = ['run-checks.mjs', 'old-findings.mjs', 'own-checks.mjs', 'proof.mjs'].map(
  (file) => `${CHECKS}/${file}`,
);
const USES_SANDBOX = /^import \{[^}]*\bwithCommands\b[^}]*\} from (['"])\.\/sandbox\/commands\.mjs\1/m;

const readIn = (repository, file) => {
  const path = join(repository.folder, file);
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
};

const withoutReturns = (text) => text?.replaceAll('\r\n', '\n');
const isSame = (file, one, two) =>
  file.endsWith('.json')
    ? isDeepStrictEqual(JSON.parse(one), JSON.parse(two))
    : withoutReturns(one) === withoutReturns(two);

function proveBranch(repository, { mainBranch }) {
  if (!repository.commitOf('HEAD')) {
    return 'There is no commit yet. Make the first one after a yes: git commit --allow-empty -m "Initial commit"';
  }
  return repository.branch === 'no branch' || isMainBranch(repository.branch, mainBranch)
    ? `The setup is on ${repository.branch}. Make a branch, because nothing is built on the main branch: git switch -c setup`
    : null;
}

const isProvenInAnOwnStep = (setup) =>
  hooksIn(chosenHooks(setup), AGENT).length > 0 ||
  (isPersonal(setup.records.consent) && stepsFor(setup).includes('agent-hooks'));

const proveNoOtherHooks = (repository, setup) =>
  isProvenInAnOwnStep(setup) ? null : proveAgentHooks(repository, setup);

function goesAroundSandbox(repository) {
  const outside = RUN_COMMANDS.filter((file) => !USES_SANDBOX.test(withoutReturns(readIn(repository, file)) ?? ''));
  return outside.length === 0
    ? null
    : `The sandbox is not used by ${outside.join(', ')}, so commands of the project would run on the computer. If the user kept an own version, ours is in .checks/updates: show the user the difference, and after a yes add withCommands() from ${SANDBOX} to it, or run update-checks.mjs --replace.`;
}

function proveChecks(repository, setup) {
  try {
    const { tools, hooks, sandbox } = settingsWithPersonal(repository, readIn(repository, SETTINGS_FILE));
    const agreed = chosenHooks(setup);
    if (hooks.length !== agreed.length || !agreed.every((name) => hooks.includes(name))) {
      return `"hooks" in ${SETTINGS_FILE}, together with ${PERSONAL_PLACE}, is not what the user said yes to: ${agreed.join(', ') || 'none'}. Run add-checks.mjs or update-checks.mjs again, or change the hooks with flow.mjs hooks. When the project now holds the choices and that file is left from before, move that file away after a yes.`;
    }
    if ((sandbox?.program ?? NO_SANDBOX) !== chosenSandbox(setup)) {
      return `"sandbox" in ${SETTINGS_FILE} or ${PERSONAL_PLACE} is not what the user chose: ${chosenSandbox(setup)}. Run flow.mjs sandbox --use <choice> with the answer of the user.`;
    }
    const around = chosenSandbox(setup) === NO_SANDBOX ? null : goesAroundSandbox(repository);
    if (around) {
      return around;
    }
    const kept = readList(repository.folder, CHECKS)?.kept ?? new Set();
    const old = filesInChecks((file) => readIn(repository, file) !== null, tools)
      .filter(({ file }) => !kept.has(file))
      .map(({ file, text }) => ({ file: `${CHECKS}/${file}`, text }))
      .filter(({ file, text }) => withoutReturns(readIn(repository, file)) !== withoutReturns(text))
      .map(({ file }) => file);
    return old.length === 0
      ? proveNoOtherHooks(repository, setup)
      : `${old.length} files are missing or not the newest version, such as ${old.slice(0, MOST_SHOWN).join(', ')}. Run update-checks.mjs in the folder of this program, and show the user its list.`;
  } catch (error) {
    return error.message;
  }
}

async function proveSandbox(repository) {
  try {
    const { problemWithIsolation } = await import(pathToFileURL(join(repository.folder, SANDBOX)).href);
    const settings = settingsWithPersonal(repository, readIn(repository, SETTINGS_FILE));
    return await problemWithIsolation(settings, { folder: repository.folder, files: repository.filesNow() });
  } catch (error) {
    return error.message;
  }
}

function proveGitHooks(repository, setup) {
  if (chosenHooks(setup).includes('protect-main')) {
    return proveMainIsProtected(repository, setup);
  }
  return areGitHooksOn(repository)
    ? null
    : `The git hooks are not on: ${hooksIn(chosenHooks(setup), GIT).join(', ')}. Run node checks/hooks/turn-on.mjs.`;
}

function proveAgentHooks(repository, { records: { consent } }) {
  try {
    const read = (file) => readIn(repository, file);
    const wrong = agentHookFiles(repository, consent).filter(
      ({ file, change }) => read(file) === null || !isSame(file, change(read(file)), read(file)),
    );
    return wrong.length === 0
      ? null
      : `${wrong.map(({ file }) => file).join(' and ')} does not have exactly the hooks that the user said yes to: ${hooksIn(consent.hooks, AGENT).join(', ') || 'none'}. Run add-checks.mjs or update-checks.mjs again.`;
  } catch (error) {
    return error.message;
  }
}

function proveGreen(repository) {
  return repository.isClean() && hasReceipt(repository, 'HEAD')
    ? null
    : 'The last commit has no green check, or there are changes that are not committed. Commit, and run node checks/check.mjs.';
}

const PROOFS = {
  branch: proveBranch,
  'agent-sandbox': (repository, setup) => problemWithMode(repository, setup),
  checks: proveChecks,
  sandbox: proveSandbox,
  'git-hooks': proveGitHooks,
  'agent-hooks': proveAgentHooks,
  green: proveGreen,
  trial: (repository, _setup, errors) => tryEveryTool(repository, errors),
};
const STAYS_TRUE = ['agent-sandbox', 'checks', 'git-hooks', 'agent-hooks'];

export const prove = (repository, setup, name, errors) => PROOFS[name](repository, setup, errors);

function trialIsOld(repository, { records }) {
  return records.trial.commit === repository.commitOf('HEAD')
    ? null
    : 'There are new commits since the trial, so it has to be done again.';
}

const again = (repository, setup, name) =>
  name === 'trial' ? trialIsOld(repository, setup) : prove(repository, setup, name);

export function firstBroken(repository, setup, { isFinished }) {
  if (isFinished && setup.draft && setup.records.placement) {
    const problem = activationProblem(repository);
    if (problem) return { name: 'placement', problem };
  }
  const needed = stepsFor(setup);
  const names = (isFinished ? STAYS_TRUE : [...STAYS_TRUE, 'green', 'trial']).filter(
    (name) => needed.includes(name) && setup.records[name]?.state === 'done',
  );
  const found = names.map((name) => ({ name, find: () => again(repository, setup, name) }));
  for (const { name, find } of found) {
    const problem = find();
    if (problem) {
      return { name, problem };
    }
  }
  return null;
}
