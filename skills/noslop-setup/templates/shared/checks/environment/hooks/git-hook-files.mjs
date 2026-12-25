import { accessSync, constants, existsSync, readdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { hooksFolderOf } from '../../hooks/last-starts.mjs';
import { throughAnotherScript } from './through-another-script.mjs';

export const EVENTS = [
  'applypatch-msg',
  'pre-applypatch',
  'post-applypatch',
  'pre-commit',
  'pre-merge-commit',
  'prepare-commit-msg',
  'commit-msg',
  'post-commit',
  'pre-rebase',
  'post-checkout',
  'post-merge',
  'pre-push',
  'pre-receive',
  'update',
  'proc-receive',
  'post-receive',
  'post-update',
  'reference-transaction',
  'push-to-checkout',
  'pre-auto-gc',
  'post-rewrite',
  'sendemail-validate',
  'post-index-change',
];
const SIGN = /^: NoSlop$/m;
const COMMENT = /^[ \t]*#.*$/gm;
const NAMES_THE_CHECKS = /git-hook\.mjs/;
const STARTS_THE_CHECKS = /^(?:exec )?node (?:"\$checks"|["']?[\w./-]*git-hook\.mjs\b)/;
const ENDS = /^(?:exit|return)\b/;
const HAS_BRANCHES = /^[ \t]*(?:if|case|while|until|for|exit|return|function)\b|\(\)\s*\{|<<|\\$/m;
const HUSKY_RUNNERS = '_';

export function canRun(path) {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function whatItStarts(text) {
  const lines = text.replace(COMMENT, '').split(/\r?\n/);
  const start = lines.findIndex((line) => STARTS_THE_CHECKS.test(line));
  const before = lines.slice(0, Math.max(start, 0));
  if (SIGN.test(text)) {
    const isOurs = start !== -1 && !before.some((line) => ENDS.test(line));
    return {
      isOurs,
      problem: isOurs
        ? null
        : 'It is a hook from NoSlop, but it does not start the checks. Run node checks/hooks/turn-on.mjs',
    };
  }
  const isOurs = start !== -1 && !HAS_BRANCHES.test(before.join('\n'));
  const isUnclear = !isOurs && NAMES_THE_CHECKS.test(lines.join('\n'));
  return {
    isOurs,
    doubt: isUnclear ? 'It names the checks of NoSlop, but this page cannot tell if it starts them' : null,
  };
}

const eventsIn = (folder) => (existsSync(folder) ? readdirSync(folder).filter((name) => EVENTS.includes(name)) : []);

function whyNotRunning(project, folder, name) {
  const started = join(folder, name);
  if (!existsSync(started)) {
    return `Git does not run it, because ${project.nameOf(started)} is missing. Install the packages again to turn Husky on`;
  }
  return canRun(started)
    ? null
    : `Git skips it, because it may not be run as a program. Run chmod +x "${project.nameOf(started)}"`;
}

function readHook(project, path) {
  try {
    const text = project.read(path);
    return { text, ...whatItStarts(text) };
  } catch ({ message }) {
    const doubt = `This page cannot tell what it starts, because ${message}`;
    return { text: doubt, isOurs: false, doubt };
  }
}

export function readGitHookFiles(project) {
  const folder = hooksFolderOf(project.repository);
  const written = basename(folder) === HUSKY_RUNNERS ? dirname(folder) : folder;
  const files = eventsIn(written).map((name) => {
    const path = join(written, name);
    const hook = { ...readHook(project, path), name, path };
    const notRunning = whyNotRunning(project, folder, name);
    const through = hook.isOurs
      ? null
      : throughAnotherScript(project.repository, hook, { hooksFolder: folder, notRunning });
    return { ...hook, problem: notRunning ?? hook.problem ?? null, ...through };
  });
  return { folder: project.nameOf(written), isThere: existsSync(written), files };
}
