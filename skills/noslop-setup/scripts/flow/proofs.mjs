import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hasReceipt } from '../../templates/shared/checks/receipt.mjs';
import { readSettings, SETTINGS_FILE } from '../../templates/shared/checks/settings.mjs';
import { checkFiles } from '../project-files.mjs';
import { isMainBranch, proveMainIsProtected } from './protected-main.mjs';
import { tryEveryTool } from './trial.mjs';

const DASHBOARD_HOOKS = { '.claude/settings.json': 'start-dashboard.mjs', '.codex/hooks.json': 'run-dashboard.mjs' };
const MOST_SHOWN = 5;

const readIn = (repository, file) => {
  const path = join(repository.folder, file);
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
};

const withoutReturns = (text) => text?.replaceAll('\r\n', '\n');

function proveBranch(repository, { mainBranch }) {
  if (!repository.commitOf('HEAD')) {
    return 'There is no commit yet. Make the first one after a yes: git commit --allow-empty -m "Initial commit"';
  }
  return repository.branch === 'no branch' || isMainBranch(repository.branch, mainBranch)
    ? `The setup is on ${repository.branch}. Make a branch, because nothing is built on the main branch: git switch -c setup`
    : null;
}

function proveChecks(repository) {
  try {
    const { tools } = readSettings(readIn(repository, SETTINGS_FILE));
    const old = checkFiles((file) => readIn(repository, file) !== null, tools)
      .filter(({ file, text }) => withoutReturns(readIn(repository, file)) !== withoutReturns(text))
      .map(({ file }) => file);
    return old.length === 0
      ? null
      : `${old.length} files are missing or not the newest version, such as ${old.slice(0, MOST_SHOWN).join(', ')}. Run update-checks.mjs in the folder of this program, and show the user git diff.`;
  } catch (error) {
    return error.message;
  }
}

function startsWith(repository, file, script) {
  try {
    const { hooks } = JSON.parse(readIn(repository, file) ?? '{}');
    return (hooks?.SessionStart ?? []).some((entry) => entry.hooks?.some(({ command }) => command?.includes(script)));
  } catch {
    return false;
  }
}

function proveDashboard(repository) {
  return Object.entries(DASHBOARD_HOOKS).some(([file, script]) => startsWith(repository, file, script))
    ? null
    : 'No hook starts the dashboard. Run add-checks.mjs again with --claude or --codex, or use "decline" with the answer of the user.';
}

function proveGreen(repository) {
  return repository.isClean() && hasReceipt(repository, 'HEAD')
    ? null
    : 'The last commit has no green check, or there are changes that are not committed. Commit, and run node checks/check.mjs.';
}

const PROOFS = {
  branch: proveBranch,
  checks: proveChecks,
  'main-protected': proveMainIsProtected,
  dashboard: proveDashboard,
  green: proveGreen,
  trial: (repository, _setup, errors) => tryEveryTool(repository, errors),
};
const STAYS_TRUE = ['checks', 'main-protected', 'dashboard'];

export const prove = (repository, setup, name, errors) => PROOFS[name](repository, setup, errors);

function trialIsOld(repository, { records }) {
  return records.trial.commit === repository.commitOf('HEAD')
    ? null
    : 'There are new commits since the trial, so it has to be done again.';
}

const again = (repository, setup, name) =>
  name === 'trial' ? trialIsOld(repository, setup) : prove(repository, setup, name);

export function firstBroken(repository, setup, { isFinished }) {
  const names = (isFinished ? STAYS_TRUE : [...STAYS_TRUE, 'green', 'trial']).filter(
    (name) => setup.records[name]?.state === 'done',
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
