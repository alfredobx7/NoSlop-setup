import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { SANDBOX_PROGRAMS } from '../templates/shared/checks/settings.mjs';

export const NO_SANDBOX = 'none';
const CHOICES = [...SANDBOX_PROGRAMS, NO_SANDBOX];
const NODE = `docker.io/library/node:${process.versions.node.split('.')[0]}-slim`;
const PYTHON = 'docker.io/library/python:3.13-slim';

const OPTIONS = ['image', 'setup', 'install'];
const COREPACK = '(command -v corepack || npm install --global corepack) && corepack enable';

const PNPM = { image: NODE, setup: COREPACK, install: 'pnpm install --frozen-lockfile' };

const UNTIL_THE_FIRST_LIST = { ...PNPM, install: `if [ -f package.json ]; then ${PNPM.install}; fi` };

const USUAL = [
  { file: 'pnpm-lock.yaml', ...PNPM },
  { file: 'yarn.lock', image: NODE, setup: COREPACK, install: 'yarn install --immutable' },
  { file: 'package-lock.json', image: NODE, install: 'npm ci' },
  {
    file: 'uv.lock',
    image: 'ghcr.io/astral-sh/uv:python3.13-bookworm-slim',
    install: 'uv sync --frozen --no-install-project',
  },
  { file: 'requirements.txt', image: PYTHON, install: 'python -m pip install --user -r requirements.txt' },
  { file: 'pyproject.toml', image: PYTHON },
  { file: 'bun.lock', image: NODE },
  { file: 'bun.lockb', image: NODE },
  { file: 'package.json', ...PNPM },
  { file: '.', image: NODE },
];

export const SANDBOX_RISK =
  'a test, a build or a package can change or delete other files on the computer, read secrets and use the internet.';

export const sandboxList = () =>
  [
    'Sandbox, where the tests, the build and the own checks run:',
    '  docker: recommended. A closed container for every run, without the internet, without the files of the computer and without the secrets of the user. Needs Docker, which has to be running.',
    '  podman: the same, with Podman.',
    `  none: they run on the computer, in a copy with its own packages. Without a sandbox, ${SANDBOX_RISK}`,
  ].join('\n');

export function readSandbox(given) {
  const choice = given?.trim();
  if (!CHOICES.includes(choice)) {
    throw new Error(`Give --sandbox with what the user chose: ${CHOICES.join(', ')}.\n${sandboxList()}`);
  }
  return choice;
}

export function sandboxSettings(project, choice, options = {}, old = null, startsEmpty = false) {
  if (choice === NO_SANDBOX) {
    return null;
  }
  const { file, ...known } = USUAL.find(({ file }) => existsSync(join(project, file)));
  const usual = file === '.' && startsEmpty ? UNTIL_THE_FIRST_LIST : known;
  const given = Object.entries(options).filter(([name, value]) => OPTIONS.includes(name) && value !== undefined);
  return { ...(old ?? usual), ...Object.fromEntries(given), program: choice };
}
