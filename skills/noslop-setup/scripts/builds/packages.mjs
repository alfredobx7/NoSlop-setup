import { isDeepStrictEqual } from 'node:util';
import { baseFor, handInChanges } from './collect.mjs';
import { describe } from './describe.mjs';
import { prepare } from './hand-in.mjs';
import { makePackageList } from './package-list.mjs';
import { readBuild } from './records.mjs';
import { text } from './text-field.mjs';

const NAME = '(?:@[a-z0-9][a-z0-9._-]*\\/)?[a-z0-9][a-z0-9._-]*';
const PACKAGE = new RegExp(`^${NAME}$`);
const PACKAGE_WITH_VERSION = new RegExp(`^${NAME}(?:@(?:[\\^~]?\\d[\\w.+-]*|[a-z]+))?$`);
const NAME_OF_A_SCRIPT = /^[a-z][a-z0-9:_-]*$/;
const MOST_IN_A_LIST = 50;

const listOf = (description) => ({ type: 'array', items: text('The name of one package.'), description });

export const PACKAGES_TOOL = {
  name: 'packages',
  description:
    'Adds or removes packages of a JavaScript or TypeScript project, and makes package.json when there is none. A program makes the lists in a closed container, with pnpm or npm, and no agent takes part. It only uses versions that are at least a day old. Show the user every package and script, and what each is for, before you ask for the approval. The gatekeeper judges the change, and the user approves the files with a command in an own terminal. Then call packages again with the same values. Only the user merges. Code can use a package after the merge.',
  inputSchema: {
    type: 'object',
    properties: {
      name: text('A short name in English, with small letters, digits and -. It is also the name of the branch.'),
      add: listOf('Packages that the finished program needs, such as react or react@19.'),
      dev: listOf('Packages that are only for the work, such as vitest.'),
      remove: listOf('Packages to take away, without a version.'),
      scripts: {
        type: 'object',
        additionalProperties: { type: 'string' },
        description: 'Commands for "scripts" in package.json, such as {"test": "vitest run --passWithNoTests"}.',
      },
      message: text(
        'The text of the pull request: a short title, an empty line, and then "## What\'s new" and "## Why", each with a few plain sentences.',
      ),
      approval: text('The exact words that the user approved this change with. Never write them yourself.'),
    },
    required: ['name', 'message', 'approval'],
    additionalProperties: false,
  },
};

function demandList(packages, pattern, field) {
  const isList = Array.isArray(packages) && packages.length <= MOST_IN_A_LIST;
  const wrong = isList ? packages.find((name) => typeof name !== 'string' || !pattern.test(name)) : packages;
  if (isList && wrong === undefined) return;
  throw new Error(
    `Nothing was changed: "${field}" needs at most ${MOST_IN_A_LIST} names of packages from the public list, such as react or react@19. Addresses, files and other sources cannot be used.`,
  );
}

function demandScripts(scripts) {
  const isObject = scripts !== null && typeof scripts === 'object' && !Array.isArray(scripts);
  const isRight = ([name, command]) =>
    NAME_OF_A_SCRIPT.test(name) && typeof command === 'string' && command.trim() !== '' && !/[\r\n]/.test(command);
  if (isObject && Object.entries(scripts).every(isRight)) return;
  throw new Error(
    'Nothing was changed: "scripts" needs names with small letters, and one command on one line for each.',
  );
}

function requestOf({ add = [], dev = [], remove = [], scripts = {} }) {
  demandList(add, PACKAGE_WITH_VERSION, 'add');
  demandList(dev, PACKAGE_WITH_VERSION, 'dev');
  demandList(remove, PACKAGE, 'remove');
  demandScripts(scripts);
  if ([add, dev, remove, Object.keys(scripts)].every(({ length }) => length === 0)) {
    throw new Error('Nothing was changed: name the packages in "add", "dev" or "remove", or give "scripts".');
  }
  return { add, dev, remove, scripts };
}

export async function changePackages(given, { repository, run }) {
  const packages = requestOf(given);
  await prepare(repository, given, { packages, made: readBuild(repository, given.name)?.made });
  await run(given.name);
  return describe(readBuild(repository, given.name));
}

export const packagesStep =
  (repository, { make = makePackageList, settings: given } = {}) =>
  async (build, save) => {
    const base = baseFor(repository, build.name);
    const { mainCommit } = base;
    const program = (given ?? base.settings).sandbox?.program;
    if (!program)
      throw new Error(
        'Nothing was changed: the package list is made in a closed container, and the tests have no sandbox.',
      );
    const from = { mainCommit, request: build.packages };
    const isMade = isDeepStrictEqual(build.made?.from, from);
    const changes = isMade ? build.made.changes : await make(repository, { ...from, program });
    if (changes.length === 0)
      throw new Error('Nothing was handed in: the package list on main already has all of this.');
    save({ made: { from, changes } });
    const commit = await handInChanges(base, { ...build, message: build.task, changes });
    return { state: 'judge', commit };
  };
