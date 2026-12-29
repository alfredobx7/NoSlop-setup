import { SESSION_VARIABLES } from './agent-session.mjs';

const ASSIGNMENT = /^(?:\$env:)?\w+=/i;
const PLAIN_STARTERS = ['command', 'time', 'nohup', 'then', 'do', 'else', '!'];
const STARTERS_WITH_OPTIONS = new Map([
  ['sudo', /^-[ugpCh]$/],
  ['env', /^(-u|-C|--unset|--chdir)$/],
  ['exec', /^-a$/],
  ['nice', /^(-n|--adjustment)$/],
  ['timeout', /^(-k|-s|--kill-after|--signal)$/],
]);
export const programOf = (word) =>
  word
    .split(/[\\/]/)
    .at(-1)
    .replace(/\.exe$/i, '')
    .toLowerCase();

const isStarter = (word) => PLAIN_STARTERS.includes(word) || STARTERS_WITH_OPTIONS.has(programOf(word));
const FORGETS_EVERYTHING = /^(-|-i|--ignore-environment)$/;
const USES_GIT = /\bgit\b|\breview\.mjs\b/;
const HOOKS_OFF = /^(?:\$env:)?HUSKY=0$/i;
const HOOKS_PATH_BY_VARIABLE = /^(?:\$env:)?GIT_CONFIG_\w+=.*core\.hookspath/is;

const names = SESSION_VARIABLES.join('|');
const FORGETS_SESSION = new RegExp(`^(?:\\$env:)?(?:${names})=|^(?:-u|--unset=)(?:${names})$`, 'i');
const REMOVES_SESSION = new RegExp(`^(?:env:[\\\\/]?)?(?:${names})$`, 'i');

function skipOptions(rest, withValue) {
  const skipped = [];
  while (rest[0]?.startsWith('-')) {
    const option = rest.shift();
    skipped.push(option);
    if (withValue?.test(option)) skipped.push(rest.shift() ?? '');
  }
  return skipped;
}

export function splitStart(words) {
  const rest = [...words];
  const before = [];
  let isCleared = false;
  while (rest.length > 0 && (ASSIGNMENT.test(rest[0]) || isStarter(rest[0]))) {
    const word = rest.shift();
    before.push(word);
    const options = isStarter(word) ? skipOptions(rest, STARTERS_WITH_OPTIONS.get(programOf(word))) : [];
    isCleared ||= programOf(word) === 'env' && options.some((option) => FORGETS_EVERYTHING.test(option));
    before.push(...options);
    if (programOf(word) === 'timeout') before.push(rest.shift() ?? '');
  }
  return { before, rest, isCleared };
}

export function hidesFromHooks({ before, rest, isCleared }) {
  const [program = '', ...args] = rest;
  const settings = program === 'export' ? args : before;
  const unsets = before.filter((_, index) => /^(-u|--unset)$/.test(before[index - 1] ?? ''));
  return (
    settings.some((word) => HOOKS_OFF.test(word) || HOOKS_PATH_BY_VARIABLE.test(word) || FORGETS_SESSION.test(word)) ||
    before.some((word) => FORGETS_SESSION.test(word)) ||
    (isCleared && rest.some((word) => USES_GIT.test(word))) ||
    unsets.some((word) => REMOVES_SESSION.test(word)) ||
    (/^(unset|remove-item)$/i.test(program) && args.some((word) => REMOVES_SESSION.test(word))) ||
    (new RegExp(`^\\$env:(?:${names})$`, 'i').test(program) && args[0]?.startsWith('='))
  );
}
