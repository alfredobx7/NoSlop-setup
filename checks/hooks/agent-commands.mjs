import { commandsIn } from './shell-commands.mjs';

const ASSIGNMENT = /^(?:\$env:)?\w+=/i;
const STARTERS = ['sudo', 'env', 'command', 'exec', 'time', 'nohup', 'then', 'do', 'else', '!'];
const SHELLS = /^(?:bash|sh|zsh|cmd|powershell|pwsh)$/;
const RUNS_TEXT = /^(?:-\w*c|-command|\/c)$/i;
const CHANGES_FILES =
  /^(?:rm|del|erase|mv|move|ren|chmod|unlink|truncate|remove-item|move-item|rename-item|clear-content)$/;
const HOOK_FILE = /\.git[\\/]+hooks(?:[\\/]|$)/i;
const HOOKS_PATH = /^core\.hookspath$/i;
const SETS_HOOKS_PATH = /^core\.hookspath=/i;
const NO_VERIFY = /^--no-veri(?:f|fy)?$/;
const RUN_HOOKS = ['commit', 'push', 'merge', 'rebase', 'am', 'pull', 'cherry-pick', 'revert'];
const REDIRECT = /^\d*(?:>>?|<)/;
const GIT_OPTIONS_WITH_VALUE = ['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env', '--exec-path'];
const LONG_OPTIONS_WITH_VALUE = ['--message', '--file', '--author', '--date', '--template', '--grep', '--trailer'];
const SHORT_WITH_VALUE = 'mFCct';
const SHORT_WITH_ATTACHED_VALUE = 'uS';
const PULL_REQUEST =
  /\bgh(?:\.exe)?(?:\s+-\S+(?:\s+[^-\s]\S*)?)*\s+pr(?:\s+-\S+(?:\s+[^-\s]\S*)?)*\s+(create|new|edit|merge)\b/;

const programOf = (word) =>
  word
    .split(/[\\/]/)
    .at(-1)
    .replace(/\.exe$/i, '')
    .toLowerCase();

function skipsWithLetter(option, isCommit) {
  const letters = [...option.slice(1)];
  const stopsAt = letters.findIndex((letter) => (SHORT_WITH_VALUE + SHORT_WITH_ATTACHED_VALUE).includes(letter));
  const flags = stopsAt === -1 ? letters : letters.slice(0, stopsAt);
  return {
    skips: isCommit && flags.includes('n'),
    takesNext: stopsAt === letters.length - 1 && SHORT_WITH_VALUE.includes(letters[stopsAt]),
  };
}

function skipsHooks(args, isCommit) {
  const rest = [...args];
  while (rest.length > 0) {
    const option = rest.shift();
    if (option === '--') {
      return false;
    }
    if (NO_VERIFY.test(option)) {
      return true;
    }
    const { skips, takesNext } = /^-[a-zA-Z]/.test(option) ? skipsWithLetter(option, isCommit) : {};
    if (skips) {
      return true;
    }
    if (takesNext || LONG_OPTIONS_WITH_VALUE.includes(option)) {
      rest.shift();
    }
  }
  return false;
}

function changesHooksPath(args) {
  const redirect = args.findIndex((word) => REDIRECT.test(word));
  const names = (redirect === -1 ? args : args.slice(0, redirect)).filter(
    (word) => !word.startsWith('-') && word !== 'set',
  );
  return HOOKS_PATH.test(names[0] ?? '') && names.length > 1;
}

function gitGoesAround(args) {
  const rest = [...args];
  while (rest[0]?.startsWith('-')) {
    const option = rest.shift();
    const value = GIT_OPTIONS_WITH_VALUE.includes(option) ? rest.shift() : option.replace(/^-c|^--config-env=/, '');
    if (SETS_HOOKS_PATH.test(value ?? '')) {
      return true;
    }
  }
  const [action, ...options] = rest;
  if (action === 'config') {
    return changesHooksPath(options);
  }
  return RUN_HOOKS.includes(action) && skipsHooks(options, action === 'commit');
}

function isBypass(words) {
  const start = words.findIndex((word) => !ASSIGNMENT.test(word) && !STARTERS.includes(word));
  const before = start === -1 ? words : words.slice(0, start);
  if (before.some((word) => /^(?:\$env:)?HUSKY=0$/i.test(word)) || words.join(' ') === 'export HUSKY=0') {
    return true;
  }
  const [first, ...args] = start === -1 ? [''] : words.slice(start);
  const program = programOf(first);
  if (program === 'git') {
    return gitGoesAround(args);
  }
  if (SHELLS.test(program)) {
    const place = args.findIndex((word) => RUNS_TEXT.test(word));
    return place !== -1 && goesAroundHooks(args.slice(place + 1).join(' '));
  }
  return CHANGES_FILES.test(program) && args.some((word) => HOOK_FILE.test(word));
}

export function goesAroundHooks(command) {
  return commandsIn(command).some(isBypass);
}

export const savesReview = (command) =>
  commandsIn(command).some(
    (words) =>
      words.some((word) => /^--approve(=|$)/.test(word)) && words.some((word) => /(^|[\\/])review\.mjs$/.test(word)),
  );

export const pullRequestAction = (command) => PULL_REQUEST.exec(command)?.[1] ?? null;

const PATCHED_FILE = /^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+)$/gm;

export const filesInPatch = (patch) => [...patch.matchAll(PATCHED_FILE)].map(([, file]) => file.trim());

const READS_SKILL = /\b(?:cat|type|bat|nl|less|more|sed|Get-Content|gc)\b[^|;&\n]*poteto-mode[\\/]+SKILL\.md/i;

export const readsSkill = (command) => READS_SKILL.test(command);
