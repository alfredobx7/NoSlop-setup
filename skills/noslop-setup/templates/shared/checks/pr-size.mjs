import { parseArgs } from 'node:util';
import { Repository } from './git.mjs';
import { plural } from './results.mjs';
import { readSettings, SETTINGS_FILE, SettingsError } from './settings.mjs';

const HELP = `Usage: node checks/pr-size.mjs [--base <branch>]

Stops a pull request that changes too many lines of code. Tests, documentation, lint and lock files do not count.

  --base <branch>  The branch the pull request goes to. The default is "base" in checks/settings.json.
  --help           Show this help.`;

const MOST_SHOWN = 10;
const CHANGE = /^(?<added>[^\t]*)\t(?<removed>[^\t]*)\t(?<name>[\s\S]*)$/;
const RENAMED = '';
const NOT_TEXT = '-';

const linesIn = (text) => (text ?? '').replace(/\n$/, '').split('\n').length;

function changedLines(repository, base) {
  const withoutAttributes = { GIT_ATTR_SOURCE: repository.git('hash-object', '-t', 'tree', '--stdin') };
  const parts = repository
    .rawGit(withoutAttributes, 'diff', '--numstat', '--find-renames', '--no-ext-diff', '-z', base, 'HEAD')
    .split('\0')
    .slice(0, -1);
  const files = [];
  while (parts.length > 0) {
    const { added, removed, name } = CHANGE.exec(parts.shift()).groups;
    const [from, file] = name === RENAMED ? parts.splice(0, 2) : [name, name];
    files.push({ from, file, lines: added === NOT_TEXT ? null : Number(added) + Number(removed) });
  }
  return files;
}

function tooLarge(count, most) {
  return `This pull request changes ${count} lines of code, and at most ${most} are allowed. Added and removed lines count. Tests, documentation, lint and lock files do not. Split it into smaller pull requests that each do one thing and work on their own.`;
}

const nameOf = (file) => file.replace(/\p{Cc}/gu, '?');

function listOf(files) {
  const largest = [...files].sort((a, b) => b.lines - a.lines).slice(0, MOST_SHOWN);
  return [
    'The largest changes:',
    ...largest.map(({ file, lines }) => `${String(lines).padStart(7)}  ${nameOf(file)}`),
  ].join('\n');
}

function checkSize(wanted) {
  const repository = new Repository(process.cwd());
  const { base } = repository.findBase(wanted ?? readSettings(repository.read('HEAD', SETTINGS_FILE)).base, 'HEAD', {
    includeUncommitted: false,
  });
  if (!base) {
    console.log('This is the first commit, so there is nothing to compare with.');
    return 0;
  }
  const settings = readSettings(repository.read(base, SETTINGS_FILE) ?? repository.read('HEAD', SETTINGS_FILE));
  const wholeFile = (file) => linesIn(repository.read('HEAD', file));
  const files = changedLines(repository, base)
    .filter(({ file }) => settings.countsAsCode(file))
    .map(({ from, file, lines }) => ({
      file,
      lines: lines === null || !settings.countsAsCode(from) ? wholeFile(file) : lines,
    }))
    .filter(({ lines }) => lines > 0);
  const count = files.reduce((total, { lines }) => total + lines, 0);
  if (count <= settings.mostCodeLines) {
    console.log(
      `This pull request changes ${plural(count, 'line')} of code. At most ${settings.mostCodeLines} are allowed.`,
    );
    return 0;
  }
  console.log(
    `${process.env.GITHUB_ACTIONS ? '::error title=Too many lines of code::' : ''}${tooLarge(count, settings.mostCodeLines)}\n\n${listOf(files)}`,
  );
  return 1;
}

try {
  const { values } = parseArgs({ options: { base: { type: 'string' }, help: { type: 'boolean', short: 'h' } } });
  if (values.help) {
    console.log(HELP);
  } else {
    process.exitCode = checkSize(values.base);
  }
} catch (error) {
  console.error(
    error instanceof SettingsError || error.code?.startsWith('ERR_PARSE_ARGS')
      ? error.message
      : `The size could not be checked: ${error.stack}`,
  );
  process.exitCode = 2;
}
