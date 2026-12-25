#!/usr/bin/env node
import '../skills/noslop-setup/templates/shared/checks/installed-programs.mjs';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { describeList, hasYours } from '../skills/noslop-setup/scripts/update/describe-list.mjs';
import { olderFilesOf } from '../skills/noslop-setup/scripts/update/fingerprints.mjs';
import {
  applyChoice,
  isUpToDate,
  KEEP,
  keptIn,
  lookAt,
  onlyAdds,
  REPLACE,
} from '../skills/noslop-setup/scripts/update/installed-files.mjs';
import { ask } from './ask.mjs';

const SKILL = fileURLToPath(new URL('../skills/noslop-setup', import.meta.url));
const COMMAND = 'npx github:alfredobx7/NoSlop-setup';
const STOP = 'stop';
const AGENTS = {
  claude: { name: 'Claude Code', folder: '.claude/skills/noslop-setup', start: '/noslop-setup' },
  codex: { name: 'Codex', folder: '.agents/skills/noslop-setup', start: '$noslop-setup' },
};
const HELP = `Usage: ${COMMAND} [options]

Downloads the noslop-setup skill to the project in this folder, or updates it.
It shows a list first, and overwrites or removes nothing without a yes.

  --agents <names>   claude, codex or all. Without it, the ones that already have the skill, or a question.
  --keep             Yes: update, and leave every file that you changed as it is.
  --replace          Yes: replace the files that you changed too. A copy of them is saved in .checks/updates.
  --list             Only show the list.
  --help             Show this help.`;

function topFolder(folder) {
  try {
    const top = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: folder, encoding: 'utf8', stdio: 'pipe' });
    return realpathSync.native(top.trim());
  } catch {
    return null;
  }
}

function findProject() {
  const project = realpathSync.native(process.cwd());
  if (project === realpathSync.native(homedir())) {
    throw new Error('This is your home folder. Open the folder of your project, and run the command there.');
  }
  const top = topFolder(project);
  if (top !== null && top !== project) {
    throw new Error(`Run the command in the top folder of the project: ${top}`);
  }
  return project;
}

const skillFiles = () =>
  readdirSync(SKILL, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .map((path) => ({ file: relative(SKILL, path).replaceAll('\\', '/'), text: readFileSync(path, 'utf8') }));

function namedAgents(text) {
  const names = text === 'all' ? Object.keys(AGENTS) : text.split(',').map((name) => name.trim());
  const unknown = names.filter((name) => !Object.hasOwn(AGENTS, name));
  if (unknown.length > 0) {
    throw new Error(`Unknown agent: ${unknown.join(', ')}. Use claude, codex or all.`);
  }
  return names;
}

async function chooseAgents(project, { agents }) {
  if (agents !== undefined) {
    return namedAgents(agents);
  }
  const installed = Object.keys(AGENTS).filter((name) => existsSync(join(project, AGENTS[name].folder)));
  if (installed.length > 0) {
    return installed;
  }
  if (!process.stdin.isTTY) {
    throw new Error(`Nothing was changed. Say which agent you use: ${COMMAND} --agents claude, codex or all`);
  }
  const chosen = await ask(
    'Which agent do you use?',
    [
      { name: 'claude', text: 'Claude Code' },
      { name: 'codex', text: 'Codex' },
      { name: 'all', text: 'Both' },
      { name: STOP, text: 'Stop, change nothing' },
    ],
    { whenClosed: STOP },
  );
  return chosen === STOP ? [] : namedAgents(chosen);
}

function foldersOf(project, names) {
  const placeOf = (folder) => {
    const path = join(project, folder);
    return existsSync(path) ? realpathSync.native(path) : path;
  };
  const folders = names.map((name) => AGENTS[name].folder);
  const places = folders.map(placeOf);
  return folders.filter((_, index) => places.indexOf(places[index]) === index);
}

async function chooseWhatToDo(looks, { keep, replace, list }) {
  if (list) {
    return STOP;
  }
  if (keep || replace || looks.every(onlyAdds)) {
    return replace ? REPLACE : KEEP;
  }
  if (!process.stdin.isTTY) {
    throw new Error('\nNothing was changed. Run the command again with --keep or --replace.');
  }
  const answers = hasYours(looks)
    ? [
        { name: KEEP, text: 'Keep my files, and update everything else' },
        { name: REPLACE, text: 'Replace my files too, and save a copy of them' },
      ]
    : [{ name: KEEP, text: 'Update' }];
  return ask('What do you want to do?', [...answers, { name: STOP, text: 'Stop, change nothing' }], {
    whenClosed: STOP,
  });
}

function report(project, names, choice, copies) {
  const saved =
    choice === REPLACE ? 'Your own versions are saved in' : 'You kept your files. Our new versions of them are in';
  const starts = names.map((name) => `  ${AGENTS[name].name}: ${AGENTS[name].start}`).join('\n');
  const checks = existsSync(join(project, 'checks/settings.json'))
    ? '\n\nThe checks in checks/ were not changed. Ask your agent to update them: it shows the same kind of list first.'
    : '';
  return `\nDone.${copies ? ` ${saved} ${copies}` : ''}\n\nOpen your agent in this folder and write:\n${starts}${checks}`;
}

async function main() {
  const { values } = parseArgs({
    options: {
      agents: { type: 'string' },
      keep: { type: 'boolean' },
      replace: { type: 'boolean' },
      list: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    return HELP;
  }
  if ([values.keep, values.replace, values.list].filter(Boolean).length > 1) {
    throw new Error('Use only one of --keep, --replace and --list.');
  }
  const project = findProject();
  const names = await chooseAgents(project, values);
  const next = skillFiles();
  const older = olderFilesOf('');
  const looks = foldersOf(project, names).map((folder) => lookAt({ project, folder, next, older }));
  const waiting = looks.filter((look) => !isUpToDate(look, values.replace || values.list ? REPLACE : KEEP));
  if (names.length > 0 && waiting.length === 0) {
    if (!values.list) {
      applyChoice(
        looks.filter(({ hasList }) => !hasList),
        KEEP,
      );
    }
    const kept = keptIn(looks);
    return `The skill is already up to date.${kept > 0 ? ` You keep your own version of ${kept} ${kept === 1 ? 'file' : 'files'}.` : ''}`;
  }
  if (waiting.length > 0) {
    console.log(waiting.map(describeList).join('\n\n'));
  }
  const choice = waiting.length === 0 ? STOP : await chooseWhatToDo(waiting, values);
  return choice === STOP ? '\nNothing was changed.' : report(project, names, choice, applyChoice(waiting, choice));
}

try {
  console.log(await main());
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
