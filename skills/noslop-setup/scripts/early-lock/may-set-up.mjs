import { existsSync, realpathSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const PROGRAMS = ['flow', 'look-at-project', 'check-computer', 'add-checks', 'update-checks'];
const BETWEEN_COMMANDS = { Bash: ' && ', PowerShell: '; ' };
const WORDS = /^(?: (?:"[\p{L}\p{N} .,:;!?()+=@/_|<>*{}#&'[\]-]*"|[A-Za-z0-9_.,/:=-]+))*$/u;
const FOR_THE_USER = [' --command', ' --project'];
const TRY_LOCK = ' try-lock';
const UNLOCK = /(^| )"?(unlock|remove-lock)"?( |$)/;

const isIn = (folder, cwd) => existsSync(cwd) && relative(realpathSync.native(folder), realpathSync.native(cwd)) === '';

function withoutStep({ tool, command, cwd }, { root, copy }) {
  if (copy) {
    const intoCopy = `cd "${copy.replaceAll('\\', '/')}"${BETWEEN_COMMANDS[tool]}`;
    if (command.startsWith(intoCopy)) return command.slice(intoCopy.length);
    if (isIn(copy, cwd)) return command;
  }
  return isIn(root, cwd) ? command : null;
}

export function maySetUp({ tool_name: tool, tool_input: given, cwd = process.cwd() }, { root, scripts, copy }) {
  if (!Object.hasOwn(BETWEEN_COMMANDS, tool) || typeof given?.command !== 'string') return false;
  const command = withoutStep({ tool, command: given.command, cwd }, { root, copy });
  const program = PROGRAMS.find((name) => `${command} `.startsWith(`node "${scripts}/${name}.mjs" `));
  if (!program) return false;
  const words = command.slice(`node "${scripts}/${program}.mjs"`.length);
  if (!WORDS.test(words) || FOR_THE_USER.some((option) => words.replaceAll('"', '').includes(option))) return false;
  if (program === 'flow' && UNLOCK.test(words)) return false;
  if (program === 'flow' && words === TRY_LOCK) {
    writeFileSync(join(root, '.git', 'noslop', 'lock-works'), '');
    return false;
  }
  return true;
}
