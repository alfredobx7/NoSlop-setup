import { parseJson } from '../text-files.mjs';
import { firstLine, objectIn, textIn } from './shapes.mjs';

const STARTS_SCRIPT =
  /^(?:(?:npm|pnpm|yarn|bun)(?: -s| --silent)* (?:run|run-script)(?: -s| --silent)*|npm(?= test\b)|(?:pnpm|yarn)(?: -s| --silent)*) ([^\s;&|]+)(?: -- [^;&|]*)?$/;
const OPTION_OF_SIMPLE_GIT_HOOKS = 'preserveUnused';

const partOf = (text, key) => objectIn(objectIn(parseJson(text))[key]);

export function readScripts(text, _file, isSeen) {
  const scripts = partOf(text, 'scripts');
  const startsOther = (own) => (part) => {
    const name = STARTS_SCRIPT.exec(part.trim())?.[1];
    return name !== own && Object.hasOwn(scripts, name ?? '') && isSeen({ name, command: textIn(scripts[name]) });
  };
  return Object.entries(scripts)
    .map(([name, command]) => ({ name, command: textIn(command) }))
    .filter(({ name, command }) => !command.split('&&').every(startsOther(name)));
}

const hookCommands = (commands, when) =>
  [commands].flat().map((command) => ({ name: firstLine(textIn(command)), command, when }));

export const readSimpleGitHooks = (text) =>
  Object.entries(partOf(text, 'simple-git-hooks'))
    .filter(([hook]) => hook !== OPTION_OF_SIMPLE_GIT_HOOKS)
    .flatMap(([hook, command]) => hookCommands(command, `Runs at ${hook}`));

export const readLintStaged = (text) =>
  Object.entries(partOf(text, 'lint-staged')).flatMap(([pattern, commands]) =>
    hookCommands(commands, `Runs when lint-staged starts, for ${pattern}`),
  );
