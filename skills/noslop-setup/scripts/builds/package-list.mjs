import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { withFolder } from '../../templates/shared/checks/code-copy.mjs';
import { readTree } from '../../templates/shared/checks/gatekeeper/git-data.mjs';
import { isDangerousPath } from '../../templates/shared/checks/gatekeeper/path-names.mjs';
import { nameFirst } from '../../templates/shared/checks/gatekeeper/stop.mjs';
import { programOutside } from '../../templates/shared/checks/installed-programs.mjs';
import { run } from '../../templates/shared/checks/process.mjs';
import { LISTS_OF_PACKAGES, NODE, OUTSIDE_THE_PROJECT } from '../../templates/shared/checks/sandbox/image.mjs';
import { tarOf } from '../../templates/shared/checks/sandbox/tar.mjs';
import { addLines, parse, write } from '../merge.mjs';

const ORDINARY = '100644';
const PROGRAM = '100755';
const PROVE_AGE =
  'const [a, b] = process.argv[1].split(".").map(Number); if (a < 10 || (a === 10 && b < 16)) { console.error("pnpm " + process.argv[1] + " cannot leave out versions that are less than a day old. The user changes packageManager in package.json to pnpm 10.16 or newer first."); process.exit(1); }';
const MOST_SECONDS = 300;
const MOST_BYTES = 50_000_000;
const MOST_MILLISECONDS = 60_000;
const MINUTES_BEFORE_A_VERSION_IS_USED = 1440;
const LIST = 'package.json';
const IGNORED = ['node_modules/', '.env', 'dist/'];
const PNPM_SETTINGS = 'strictDepBuilds: false\n';
const OTHER_LOCKS = ['yarn.lock', 'bun.lock', 'bun.lockb', 'npm-shrinkwrap.json'];
const ANSWER = '--- noslop answer ---';

const CLOSED = [
  ...['run', '--rm', '--init', '--interactive', '--user=1000:1000', '--cap-drop=ALL'],
  ...['--security-opt=no-new-privileges', '--pids-limit=4096', '--memory=2g', '--label=noslop-sandbox=container'],
];

const MANAGERS = {
  pnpm: {
    program: 'corepack pnpm',
    prove: [`node -e '${PROVE_AGE}' "$(corepack pnpm --version)" >&2`],
    files: [LIST, 'pnpm-lock.yaml', 'pnpm-workspace.yaml'],
    options: `--lockfile-only --ignore-scripts --config.minimumReleaseAge=${MINUTES_BEFORE_A_VERSION_IS_USED} --config.ignoreWorkspaceRootCheck=true`,
  },
  npm: {
    program: 'npm',
    prove: [],
    files: [LIST, 'package-lock.json'],
    options: `--package-lock-only --ignore-scripts --no-audit --no-fund --before="$(date -u -d "-${MINUTES_BEFORE_A_VERSION_IS_USED} minutes" +%Y-%m-%dT%H:%M:%SZ)"`,
  },
};

function managerOf(main) {
  const other = OTHER_LOCKS.find((file) => main.has(file));
  if (other) {
    throw new Error(
      `Nothing was changed: the packages of this project are listed in ${other}, and this tool only knows pnpm and npm. Use build, and the user approves the list.`,
    );
  }
  return main.has('package-lock.json') ? 'npm' : 'pnpm';
}

function without(packages, names) {
  return packages && Object.fromEntries(Object.entries(packages).filter(([name]) => !names.includes(name)));
}

function firstList(old, { remove = [], scripts = {} }) {
  const value = old === null ? { private: true, type: 'module' } : parse(old, LIST);
  const known = { ...value.dependencies, ...value.devDependencies };
  const missing = remove.find((name) => !Object.hasOwn(known, name));
  if (missing) throw new Error(`Nothing was changed: ${missing} is not in ${LIST} on main.`);
  const changed = {
    ...value,
    ...(Object.keys(scripts).length > 0 ? { scripts: { ...value.scripts, ...scripts } } : {}),
    dependencies: without(value.dependencies, remove),
    devDependencies: without(value.devDependencies, remove),
  };
  return write(changed, old);
}

const quoted = (word) => `'${word}'`;

function commandsFor({ program, prove, options, files }, { add = [], dev = [] }, isNew) {
  const adding = (packages, flag) =>
    packages.length > 0 ? [`${program} add ${flag} ${options} ${packages.map(quoted).join(' ')}`] : [];
  const print = `const fs = require("fs"); const files = Object.fromEntries(${JSON.stringify(files)}.filter((file) => fs.existsSync(file)).map((file) => [file, fs.readFileSync(file, "utf8")])); process.stdout.write(JSON.stringify(files))`;
  return [
    'set -e',
    'export CI=1 HOME="$(mktemp -d)" COREPACK_ENABLE_DOWNLOAD_PROMPT=0',
    'mkdir "$HOME/project" && cd "$HOME/project"',
    'tar -xf - --no-same-owner',
    ...(isNew ? [`npm pkg set packageManager="pnpm@$(${program} --version)" >&2`] : []),
    ...prove,
    ...[...adding(add, '--save-prod'), ...adding(dev, '--save-dev'), `${program} install ${options}`].map(
      (command) => `${command} >&2`,
    ),
    `echo "${ANSWER}"`,
    `node -e '${print}'`,
  ].join('\n');
}

function readAnswer({ exitCode, startError, isTooSlow, stdout, stderr }, allowed) {
  if (exitCode !== 0 || startError) {
    const reason = isTooSlow ? 'It took too long.' : (startError?.message ?? stderr.trim());
    throw new Error(`The package list could not be made, so nothing was changed.\n${reason}`);
  }
  const files = JSON.parse(stdout.slice(stdout.indexOf(ANSWER) + ANSWER.length));
  const isRight = ([file, text]) => allowed.includes(file) && typeof text === 'string';
  if (!files[LIST] || !Object.entries(files).every(isRight)) {
    throw new Error('The package list could not be made: the container gave an answer that cannot be used.');
  }
  return files;
}

const fixedFolder = { folder: OUTSIDE_THE_PROJECT };

async function startAndRemove({ program, start }, args, options) {
  const name = `noslop-packages-${randomUUID()}`;
  try {
    return await start(programOutside(program), [...CLOSED, `--name=${name}`, ...args], { ...fixedFolder, ...options });
  } finally {
    await start(programOutside(program), ['rm', '--force', name], fixedFolder);
  }
}

function askContainer(container, lists, manager, { request, isNew }) {
  return withFolder(async (folder) => {
    for (const [file, content] of Object.entries(lists)) {
      mkdirSync(dirname(join(folder, file)), { recursive: true });
      writeFileSync(join(folder, file), content);
    }
    const input = tarOf(folder, Object.keys(lists));
    const args = [NODE, 'sh', '-c', commandsFor(manager, request, isNew)];
    const options = { input, mostSeconds: MOST_SECONDS, mostBytes: MOST_BYTES };
    return readAnswer(await startAndRemove(container, args, options), manager.files);
  });
}

export async function makePackageList(repository, { mainCommit, program, request }, start = run) {
  const main = readTree(repository, mainCommit);
  const read = (file) => repository.gitBytes(MOST_MILLISECONDS, 'cat-file', 'blob', main.get(file).id);
  const textOf = (file) => (main.has(file) ? read(file).toString('utf8') : null);
  const name = managerOf(main);
  const isNew = !main.has(LIST);
  const onMain = [...main.keys()].filter((file) => main.get(file).type === 'blob' && LISTS_OF_PACKAGES.test(file));
  const wrong = onMain.find((file) => isDangerousPath(file) || ![ORDINARY, PROGRAM].includes(main.get(file).mode));
  if (wrong) {
    throw new Error(
      `Nothing was changed: ${nameFirst([wrong])} on main is not an ordinary file, or has a name that can be read as something else. The user corrects it first.`,
    );
  }
  const lists = {
    ...Object.fromEntries(onMain.map((file) => [file, read(file)])),
    ...(isNew && !main.has('pnpm-workspace.yaml') ? { 'pnpm-workspace.yaml': PNPM_SETTINGS } : {}),
    [LIST]: firstList(textOf(LIST), request),
  };
  const files = await askContainer({ program, start }, lists, MANAGERS[name], { request, isNew });
  const made = {
    ...files,
    ...(isNew ? { '.gitignore': addLines(textOf('.gitignore'), IGNORED) } : {}),
  };
  return Object.entries(made)
    .filter(([file, text]) => text !== textOf(file))
    .map(([file, text]) => ({
      file,
      after: {
        mode: main.get(file)?.mode ?? ORDINARY,
        id: repository.gitWithInput(text, 'hash-object', '-w', '--stdin'),
      },
    }));
}
