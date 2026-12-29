import { posix } from 'node:path';
import { nameOnWindows } from './path-names.mjs';
import { NotJudged } from './stop.mjs';

const BETWEEN_WORDS = /[\s'"`;&|()<>=,]+/;
const CHANGES_FOLDER = ['cd', '-C', '--dir', '--prefix', '--cwd', '--directory', '--project'];
const PROJECT_FOLDER = /^(\$PWD|\$\{PWD\}|%CD%)\//i;
const EXTENSION = /\.[^./]+$/;

const wordsOf = (command) => command.split(BETWEEN_WORDS).filter(Boolean);
const asPath = (word) => nameOnWindows(posix.normalize(word.replaceAll('\\', '/').replace(PROJECT_FOLDER, '')));
const asPattern = (word) => new RegExp(`^(pre|post)?${word.split(/\*+/).map(escapeText).join('.*')}$`);

function escapeText(text) {
  return text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
}

function readScripts({ repository, mainCommit }, file) {
  try {
    return JSON.parse(repository.read(mainCommit, file)).scripts ?? {};
  } catch (error) {
    throw new NotJudged(
      `Nothing was judged: ${file} on the main branch cannot be read (${error.message}), so the gatekeeper does not know which programs run the tests. A person corrects it there.`,
    );
  }
}

function commandsIn({ tests, build, ownChecks, sandbox }) {
  const commands = [tests?.all, tests?.file, build, sandbox?.setup, sandbox?.install];
  return [...commands, ...ownChecks.map(({ command }) => command)].flat().filter((word) => typeof word === 'string');
}

const foldersIn = (words) =>
  words.filter((_, index) => CHANGES_FOLDER.includes(words[index - 1])).map((word) => word.replaceAll('\\', '/'));

function scriptsNamed(facts, tree, folders, words) {
  const files = folders.map((folder) => posix.join(folder, 'package.json')).filter((file) => tree.has(file));
  const scripts = files.flatMap((file) => Object.entries(readScripts(facts, file)));
  const patterns = words.filter((word) => /^[\w:.*-]+$/.test(word)).map(asPattern);
  return scripts.filter(([name]) => patterns.some((pattern) => pattern.test(name))).map(([, script]) => `${script}`);
}

export function programsOfTheTests(facts, tree) {
  const commands = new Set(commandsIn(facts.settings));
  let words = [];
  let folders = ['.'];
  let seen = 0;
  while (commands.size > seen) {
    seen = commands.size;
    words = [...commands].flatMap(wordsOf);
    folders = ['.', ...foldersIn(words)];
    for (const script of scriptsNamed(facts, tree, folders, words)) commands.add(script);
  }
  const named = new Set(folders.flatMap((folder) => words.map((word) => asPath(posix.join(folder, asPath(word))))));
  return (path) => {
    const name = nameOnWindows(path);
    const withoutExtension = name.replace(EXTENSION, '');
    return named.has(name) || (name.includes('/') && named.has(withoutExtension));
  };
}
