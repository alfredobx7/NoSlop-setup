import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Repository } from '../git.mjs';
import { NOT_WRITABLE, whyNotWritable } from '../places.mjs';
import { settingsFor } from '../settings-for.mjs';
import { GIT, hooksIn } from './catalog.mjs';
import { ownHookNames } from './own-git-hooks.mjs';

const OURS = ['pre-commit', 'pre-merge-commit', 'commit-msg', 'pre-push'];
const SIGN = 'NoSlop';
const ADVICE =
  'This branch does not have the NoSlop checks, so git is stopped. Bring them in first: git merge <main branch>';

const whenMissing = (name) => (OURS.includes(name) ? `  echo "${ADVICE}" >&2\n  exit 1` : '  exit 0');

const textFor = (name, path) => `#!/bin/sh
: ${SIGN}
checks="$(git rev-parse --show-toplevel)/${path}"
if [ ! -f "$checks" ]; then
${whenMissing(name)}
fi
exec node "$checks" ${name} "$@"
`;

function checkPlaces(repository, folder, names) {
  const problems = names
    .map((name) => ({ name, problem: whyNotWritable(repository.commonFolder, join(folder, name)) }))
    .filter(({ problem }) => problem);
  if (problems.length > 0) {
    throw new Error(
      `Nothing was changed. These hooks in ${folder} cannot be written safely:\n${problems.map(({ name, problem }) => `  ${name}${problem === 'outside' ? ' (outside .git, through a link)' : NOT_WRITABLE[problem]}`).join('\n')}\nWhat a link points to may be used elsewhere. Ask the user. To go on, replace the link with a real folder or file. To keep the hooks, copy them to a folder in the project, such as .githooks, and set "ownHooks": ".githooks" in checks/settings.json.`,
    );
  }
}

function checkThatNothingIsLost(repository, folder, names, replace) {
  const other = repository.tryGit('config', 'core.hooksPath');
  if (other) {
    throw new Error(
      `git reads its hooks from ${other}, because core.hooksPath is set. Ask the user before you change it: git config --unset core.hooksPath. To keep those hooks, set "ownHooks": "${other}" in checks/settings.json.`,
    );
  }
  const foreign = names.filter(
    (name) => existsSync(join(folder, name)) && !readFileSync(join(folder, name), 'utf8').includes(SIGN),
  );
  if (foreign.length > 0 && !replace) {
    throw new Error(
      `These hooks already exist in ${folder}: ${foreign.join(', ')}. Show them to the user. To keep them, copy them to a folder in the project, such as .githooks, and set "ownHooks": ".githooks" in checks/settings.json. Then run this again with --replace.`,
    );
  }
}

function turnOff(folder) {
  const ours = OURS.map((name) => join(folder, name)).filter(
    (path) => existsSync(path) && readFileSync(path, 'utf8').includes(SIGN),
  );
  ours.forEach((path) => {
    rmSync(path);
  });
  console.log(`The user chose no git hooks, so none are on. Removed: ${ours.length}.`);
}

function turnOn({ replace }) {
  const here = dirname(fileURLToPath(import.meta.url));
  const repository = new Repository(here);
  const folder = join(repository.commonFolder, 'hooks');
  const own = ownHookNames(repository);
  const chosen = hooksIn(settingsFor(repository, 'fast').hooks, GIT);
  if (chosen.length === 0 && own.length === 0) {
    turnOff(folder);
    return;
  }
  const names = [...new Set([...OURS, ...own])];
  checkPlaces(repository, folder, names);
  checkThatNothingIsLost(repository, folder, names, replace);
  const path = relative(repository.folder, join(here, 'git-hook.mjs')).replaceAll('\\', '/');
  mkdirSync(folder, { recursive: true });
  for (const name of names) {
    writeFileSync(join(folder, name), textFor(name, path));
    chmodSync(join(folder, name), 0o755);
  }
  console.log(
    `The git hooks are on in ${folder}, for every branch and worktree: ${chosen.join(', ')}.${own.length > 0 ? ` The project's own hooks run first: ${own.join(', ')}.` : ''}`,
  );
}

try {
  const { values } = parseArgs({ options: { replace: { type: 'boolean' } } });
  turnOn(values);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
