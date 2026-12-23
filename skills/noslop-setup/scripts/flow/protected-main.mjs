import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readJson } from '../../templates/shared/checks/files.mjs';
import { SETTINGS_FILE } from '../../templates/shared/checks/settings.mjs';
import { lastLines, runCommand } from './run-command.mjs';

const ALWAYS_PROTECTED = ['main', 'master'];

const withoutRemote = (branch) => branch?.replace(/^origin\//, '');

function branchInSettings(repository) {
  const base = readJson(join(repository.folder, SETTINGS_FILE))?.base;
  return typeof base === 'string' && repository.branchNamed(base) ? base : undefined;
}

function onlyBranch(repository) {
  const known = repository.git('for-each-ref', '--format=%(refname:lstrip=2)', 'refs/heads', 'refs/remotes');
  const names = [...new Set(known.split('\n').filter(Boolean).map(withoutRemote))];
  return names.length <= 1 ? (names[0] ?? repository.branch) : undefined;
}

export function findMainBranch(repository, given) {
  if (given && !repository.branchNamed(`origin/${withoutRemote(given)}`)) {
    throw new Error(`There is no branch named ${given}.`);
  }
  const found =
    given ??
    branchInSettings(repository) ??
    repository.tryGit('symbolic-ref', '--short', '--quiet', 'refs/remotes/origin/HEAD') ??
    ALWAYS_PROTECTED.find((name) => repository.branchNamed(name)) ??
    onlyBranch(repository);
  if (!found) {
    throw new Error('The main branch could not be found. Ask the user for its name, and run: start --main <branch>');
  }
  return withoutRemote(found);
}

export const isMainBranch = (branch, mainBranch) => [...ALWAYS_PROTECTED, mainBranch].includes(branch);

function tryPush({ folder }, remote, branch) {
  const push = runCommand('git', ['push', remote, `HEAD:refs/heads/${branch}`], { folder });
  return !push.isGreen && push.output.includes(`Pushes to ${branch} are blocked`) ? null : { branch, ...push };
}

export function proveMainIsProtected(repository, { mainBranch }) {
  const remote = mkdtempSync(join(tmpdir(), 'noslop-trial-push-'));
  try {
    runCommand('git', ['init', '--quiet', '--bare', remote], { folder: remote });
    const open = [...new Set(['main', mainBranch])]
      .map((branch) => tryPush(repository, remote, branch))
      .find((problem) => problem !== null);
    return open
      ? `A push to ${open.branch} was tried against an empty folder on this computer, and our hook did not stop it. Turn on the hooks with node checks/hooks/turn-on.mjs. If ${open.branch} is not main, "base" in checks/settings.json must name it. If a hook of the project stopped first, fix that one. Git answered:\n${lastLines(open.output) || 'nothing'}`
      : null;
  } finally {
    rmSync(remote, { recursive: true, force: true });
  }
}
