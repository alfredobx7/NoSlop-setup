import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { withFolder } from '../code-copy.mjs';
import { copyFiles, readJson } from '../files.mjs';
import { programOutside } from '../installed-programs.mjs';
import { run } from '../process.mjs';
import { outputOf } from '../results.mjs';
import { SettingsError } from '../settings.mjs';
import { isRealFile } from './tar.mjs';

export const LISTS_OF_PACKAGES =
  /(^|\/)(package\.json|package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|\.pnpmfile\.cjs|yarn\.lock|\.yarnrc\.yml|bun\.lockb?|\.npmrc|pyproject\.toml|uv\.lock|poetry\.lock|\.python-version|requirements[^/]*\.txt|requirements\/[^/]+\.txt)$|(^|\/)(patches|\.yarn\/(patches|plugins|releases))\//;
export const OUTSIDE_THE_PROJECT = dirname(process.execPath);
const MOST_LINES = 20;
const TOOLS_LIST = 'checks/tools.json';
const PACKAGE = /^@?\w[\w./-]*$/;
const EXACT_VERSION = /^\d[\w.+-]*$/;
export const NODE = 'docker.io/library/node:24-slim';
const PYTHON = 'docker.io/library/python:3.13-slim';
export const PLACES_OF_TOOLS =
  '/tools/node_modules/.bin:/tools/python/bin:/project/.venv/bin:/project/venv/bin:/project/node_modules/.bin:$PATH:/tools/node/bin';

function toolsIn(folder, files) {
  const { npm = {}, python = {} } = (files.includes(TOOLS_LIST) && readJson(join(folder, TOOLS_LIST))) || {};
  const wrong = Object.entries({ ...npm, ...python }).find(
    ([name, version]) => !PACKAGE.test(name) || !EXACT_VERSION.test(version),
  );
  if (wrong) {
    throw new SettingsError(`${TOOLS_LIST} needs the name and the exact version of a package, not ${wrong.join(' ')}.`);
  }
  const listOf = (packages, sign) => Object.entries(packages).map((entry) => entry.join(sign));
  return { npm: listOf(npm, '@').join(' '), python: listOf(python, '==').join(' ') };
}

const recipeFor = ({ image, setup, install }, { npm, python }) =>
  [
    ...(npm ? [`FROM ${NODE} AS noslop-node`] : []),
    ...(python
      ? [
          `FROM ${PYTHON} AS noslop-python`,
          `RUN python -m pip install --target /tools/python --only-binary=:all: --platform "musllinux_1_2_$(uname -m)" ${python}`,
        ]
      : []),
    `FROM ${image}`,
    'ENTRYPOINT []',
    'LABEL noslop-sandbox=image',
    'USER root',
    'RUN mkdir -p /project /home/sandbox && chown 1000:1000 /project /home/sandbox',
    ...(setup ? [`RUN ${setup}`] : []),
    ...(python ? ['COPY --from=noslop-python /tools/python /tools/python'] : []),
    ...(npm
      ? [
          'COPY --from=noslop-node /usr/local /tools/node',
          `RUN PATH="$PATH:/tools/node/bin" npm install --prefix /tools --no-audit --no-fund ${npm}`,
        ]
      : []),
    'ENV HOME=/home/sandbox COREPACK_ENABLE_DOWNLOAD_PROMPT=0 UV_NO_SYNC=1 pnpm_config_verify_deps_before_run=false',
    'ENV PATH=/project/.venv/bin:/home/sandbox/.local/bin:$PATH',
    'WORKDIR /project',
    'COPY --chown=1000:1000 lists /lists',
    'USER 1000:1000',
    'COPY --chown=1000:1000 project/ /project/',
    ...(install ? [`RUN ${install}`] : []),
    'RUN xargs -0 rm -f -- < /lists',
    '',
  ].join('\n');

const HOW_TO_CHANGE =
  'The user chose this sandbox, so nothing of the project runs outside it. To choose again, the user says so, and you run flow.mjs sandbox in the skill noslop-setup.';

export async function checkProgram({ program }) {
  const isDocker = program === 'docker';
  const args = ['info', ...(isDocker ? ['--format', '{{.OSType}}'] : [])];
  const { startError, exitCode, stdout } = await run(programOutside(program), args, { folder: OUTSIDE_THE_PROJECT });
  if (startError) {
    throw new SettingsError(
      `${program} was not found. Install it, or open a new terminal if it was installed just now. ${HOW_TO_CHANGE}`,
    );
  }
  if (exitCode !== 0) {
    throw new SettingsError(
      `${program} is not running. Start it, such as Docker Desktop, and try again. ${HOW_TO_CHANGE}`,
    );
  }
  if (isDocker && stdout.trim() !== 'linux') {
    throw new SettingsError(`Docker runs Windows containers now. Switch it to Linux containers. ${HOW_TO_CHANGE}`);
  }
}

function nameFor(recipe, folder, lists) {
  const hash = createHash('sha256').update(recipe);
  for (const file of lists) {
    hash.update(`\0${file}\0`).update(readFileSync(join(folder, file)));
  }
  return `noslop-sandbox:${hash.digest('hex').slice(0, 24)}`;
}

export async function imageFor(sandbox, { folder, files }) {
  const lists = files.filter((file) => LISTS_OF_PACKAGES.test(file) && isRealFile(join(folder, file))).sort();
  const recipe = recipeFor(sandbox, toolsIn(folder, files));
  const name = nameFor(recipe, folder, lists);
  const found = await run(programOutside(sandbox.program), ['image', 'inspect', name], { folder: OUTSIDE_THE_PROJECT });
  if (found.exitCode === 0) {
    return name;
  }
  return withFolder(async (context) => {
    mkdirSync(join(context, 'project'));
    copyFiles(folder, join(context, 'project'), lists);
    writeFileSync(join(context, 'lists'), lists.join('\0'));
    writeFileSync(join(context, 'Dockerfile'), recipe);
    const built = await run(programOutside(sandbox.program), ['build', '--tag', name, context], {
      folder: OUTSIDE_THE_PROJECT,
    });
    if (built.exitCode !== 0) {
      const lines = outputOf(built).trim().split('\n').slice(-MOST_LINES).join('\n');
      throw new SettingsError(
        `The sandbox could not be made. Correct "sandbox" in checks/settings.json: "setup" runs as root, and "install" installs the packages.\n${lines}`,
      );
    }
    return name;
  });
}
