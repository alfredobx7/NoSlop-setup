const PLACE = /^( *)INSTALL_COMMANDS$/m;
const NODE_INSTALLS = [
  ['package-lock.json', ['npm ci']],
  ['yarn.lock', ['corepack enable', 'yarn install --immutable']],
  ['bun.lock', ['npm install --global bun', 'bun install --frozen-lockfile']],
  ['bun.lockb', ['npm install --global bun', 'bun install --frozen-lockfile']],
];
const PNPM_INSTALL = ['corepack enable', 'pnpm install --frozen-lockfile'];
const USE_PYTHON_PROGRAMS = 'echo "$PWD/.venv/bin" >> "$GITHUB_PATH"';
const PYTHON_INSTALLS = [
  ['uv.lock', ['pipx install uv', 'uv sync', USE_PYTHON_PROGRAMS]],
  [
    'poetry.lock',
    ['pipx install poetry', 'poetry config virtualenvs.in-project true', 'poetry install', USE_PYTHON_PROGRAMS],
  ],
  [
    'requirements.txt',
    ['python3 -m venv .venv', '.venv/bin/python -m pip install --requirement requirements.txt', USE_PYTHON_PROGRAMS],
  ],
];

const GITLEAKS_STEP = /^ {6}- name: Install gitleaks\n(?: {8}.*\n)+/m;

const firstFound = (has, installs) => installs.find(([file]) => has(file))?.[1];

function installCommands(has, hasPrivateTools) {
  const commands = [
    ...new Set([
      ...(has('package.json') ? (firstFound(has, NODE_INSTALLS) ?? PNPM_INSTALL) : []),
      ...(firstFound(has, PYTHON_INSTALLS) ?? []),
      ...(hasPrivateTools ? ['corepack enable', 'node checks/install-tools.mjs'] : []),
    ]),
  ];
  return commands.length > 0 ? commands : ['echo "This project has nothing to install."'];
}

export const githubChecks = (template, has, { hasPrivateTools, findsSecrets }) =>
  (findsSecrets ? template : template.replace(GITLEAKS_STEP, '')).replace(PLACE, (_, indent) =>
    installCommands(has, hasPrivateTools)
      .map((command) => indent + command)
      .join('\n'),
  );
