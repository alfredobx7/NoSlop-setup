import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Repository } from '../../templates/shared/checks/git.mjs';
import { areGitHooksOn } from '../../templates/shared/checks/hooks/git-hooks-on.mjs';
import { OURS, SIGN } from '../../templates/shared/checks/hooks/hook-text.mjs';
import { NOT_WRITABLE, whyNotWritable } from '../../templates/shared/checks/places.mjs';
import { guardText, isGuard, MAIN_ONLY } from './guard-text.mjs';
import { hasOwnHooks } from './own-hooks.mjs';
import { placeInUse } from './project-side.mjs';
import { forgetWithoutHooks, goesWithoutHooks } from './without-hooks.mjs';

export const ALL_GUARDS = ['check-push', 'check-commit'];
const GUARDED = ['pre-push', 'pre-commit', 'pre-merge-commit'];
const EARLIER_CHECKS = 'checks/hooks/git-hook.mjs';

const textOf = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : null);
const folderOf = ({ commonFolder }) => join(commonFolder, 'hooks');
const otherFolder = (project) => project.tryGit('config', 'core.hooksPath');

export const guardPaths = (project) => GUARDED.map((name) => join(folderOf(project), name));

const pushGuard = (chosen) => {
  if (chosen.includes('check-push')) return guardText('pre-push');
  return chosen.includes('protect-main') ? guardText('pre-push', MAIN_ONLY) : null;
};

function wantedText(name, chosen) {
  if (name === 'pre-push') return pushGuard(chosen);
  return GUARDED.includes(name) && chosen.includes('check-commit') ? guardText(name) : null;
}

const notGuarded = (reason) =>
  `The project is not guarded against code that was not approved. ${reason} It was not changed. Tell the user.`;

function writeGuard(project, name, guard) {
  const path = join(folderOf(project), name);
  const problem = whyNotWritable(project.commonFolder, path);
  if (problem) return [notGuarded(`${path}${NOT_WRITABLE[problem] ?? ''} cannot be written safely.`)];
  const text = textOf(path);
  if (text !== null && !text.includes(SIGN)) return [notGuarded(`It has a hook of its own, ${path}.`)];
  mkdirSync(folderOf(project), { recursive: true });
  writeFileSync(path, guard);
  chmodSync(path, 0o755);
  return [];
}

export function takeAwayOurGuards(project) {
  for (const path of guardPaths(project)) if (isGuard(textOf(path))) rmSync(path);
}

export function settleHooks(project, chosen = ALL_GUARDS) {
  const other = otherFolder(project);
  if (other) {
    return OURS.some((name) => wantedText(name, chosen)) ? [notGuarded(`Git reads its hooks from ${other}.`)] : [];
  }
  return OURS.flatMap((name) => {
    const wanted = wantedText(name, chosen);
    if (wanted) return writeGuard(project, name, wanted);
    const path = join(folderOf(project), name);
    if (textOf(path)?.includes(SIGN)) rmSync(path);
    return [];
  });
}

const hasWorkingHooks = (project) => project.read('HEAD', EARLIER_CHECKS) !== null && areGitHooksOn(project);

export function guardFromTheStart(project, { isLocal }) {
  forgetWithoutHooks(project);
  if (hasWorkingHooks(project)) return [];
  if (isLocal) return settleHooks(project);
  const other = otherFolder(project);
  return other
    ? [notGuarded(`Git reads its hooks from ${other}.`)]
    : writeGuard(project, 'pre-push', guardText('pre-push'));
}

export function problemWithHooks({ where, draft, records: { consent } }) {
  if (!where || !draft || !existsSync(draft.source)) return null;
  const project = new Repository(draft.source);
  if (placeInUse(project)?.copy !== draft.folder || goesWithoutHooks(project)) return null;
  const missing = GUARDED.filter((name) => {
    const wanted = wantedText(name, consent?.hooks ?? []);
    return wanted && (otherFolder(project) || textOf(join(folderOf(project), name)) !== wanted);
  });
  return missing.length === 0
    ? null
    : `The project ${project.folder} has no guard in ${missing.join(', ')}, because it has hooks of its own. Ask the user. To get the guard, the user takes those hooks away, and flow.mjs status adds it. To go on without it, run: flow.mjs without-hooks --answer "<the exact answer of the user>"`;
}

export function hasOtherHooks(project) {
  if (otherFolder(project) || hasOwnHooks(project)) return true;
  const folder = folderOf(project);
  return (
    existsSync(folder) &&
    readdirSync(folder)
      .filter((name) => /^[a-z-]+$/.test(name) && statSync(join(folder, name), { throwIfNoEntry: false })?.isFile())
      .some((name) => !textOf(join(folder, name))?.includes(SIGN))
  );
}
