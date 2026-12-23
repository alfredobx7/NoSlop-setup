import { existsSync } from 'node:fs';
import { isAbsolute } from 'node:path';

const ONE_SCRIPT = /^(?:(?:node|python3?|bash|sh|zsh|bun) +)?((?:"[^"]+"|'[^']+'|[^\s"'])+)(?: +[\w.:=/-]+)*$/;
const SEVERAL_COMMANDS = /[|&;<>()`\n]/;
const PROJECT_FOLDER = /^\$\{?(?:CLAUDE|GEMINI|CURSOR)_PROJECT_DIR\}?(?=[\\/])/;
const PLUGIN_FOLDER = /^\$\{?CLAUDE_PLUGIN_ROOT\}?(?=[\\/])/;
const HOME_FOLDER = /^(?:~|\$\{?HOME\}?)(?=[\\/])/;
const OUTSIDE_THE_PROJECT = /^(~|\/|[A-Za-z]:)/;
const IN_A_FOLDER = /^[^-~@:][^:]*\/[^:]*$/;
const FROM_GIT_BASH = process.platform === 'win32' ? /^\// : null;

const ENDINGS = [
  '',
  '.js',
  '.ts',
  '.cjs',
  '.json',
  '.node',
  ...(process.platform === 'win32' ? ['.exe', '.cmd', '.bat'] : []),
];
const VARIABLES = /^(?:\w+=(?:"[^"]*"|'[^']*'|[^\s"'])* +)+/;

const isThere = (path) => ENDINGS.some((ending) => existsSync(`${path}${ending}`));

function scriptIn(command) {
  const [, path] = SEVERAL_COMMANDS.test(command) ? [] : (ONE_SCRIPT.exec(command.trim().replace(VARIABLES, '')) ?? []);
  return path?.replace(/["']/g, '') ?? null;
}

function pathOf(script, project, { plugin, source }) {
  const path = script
    .replace(PROJECT_FOLDER, () => project.folder)
    .replace(HOME_FOLDER, () => project.home)
    .replace(PLUGIN_FOLDER, (found) => plugin ?? found);
  if (/[$%]/.test(path) || FROM_GIT_BASH?.test(path)) {
    return null;
  }
  if (isAbsolute(path)) {
    return path;
  }
  return IN_A_FOLDER.test(path) && !plugin && !OUTSIDE_THE_PROJECT.test(source) ? project.pathOf(path) : null;
}

export function withScript(hook, project) {
  const script = hook.stopped ? null : scriptIn(hook.command);
  const path = script && pathOf(script, project, hook);
  return path && !isThere(path) ? { ...hook, stopped: `${project.nameOf(path)} does not exist` } : hook;
}
