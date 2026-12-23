export const KINDS = ['web', 'typescript', 'python'];

export const MANAGERS = {
  win32: [
    { name: 'winget', install: (id) => `winget install --id ${id} -e --source winget` },
    { name: 'scoop', install: (id) => `scoop install ${id}` },
  ],
  darwin: [{ name: 'brew', install: (id) => `brew install ${id}` }],
  linux: [
    { name: 'apt', install: (id) => `sudo apt install ${id}` },
    { name: 'brew', install: (id) => `brew install ${id}` },
  ],
};

export const PROGRAMS = [
  {
    name: 'git',
    commands: ['git'],
    why: 'saves every version of the code',
    ids: { winget: 'Git.Git', scoop: 'git', brew: 'git', apt: 'git' },
  },
  {
    name: 'Node.js',
    commands: ['node'],
    oldest: '22',
    why: 'runs the checks',
    ids: { winget: 'OpenJS.NodeJS.LTS', scoop: 'nodejs-lts', brew: 'node' },
  },
  {
    name: 'pnpm',
    commands: ['pnpm'],
    why: 'installs packages',
    ids: { winget: 'pnpm.pnpm', scoop: 'pnpm', brew: 'pnpm' },
  },
  {
    name: 'gitleaks',
    commands: ['gitleaks version'],
    oldest: '8.25',
    tool: 'gitleaks',
    why: 'stops passwords and keys',
    ids: { winget: 'Gitleaks.Gitleaks', scoop: 'gitleaks', brew: 'gitleaks' },
  },
  {
    name: 'GitHub CLI',
    commands: ['gh'],
    why: 'opens pull requests',
    isOptional: true,
    ids: { winget: 'GitHub.cli', scoop: 'gh', brew: 'gh', apt: 'gh' },
  },
  {
    name: 'Python',
    commands: ['python', 'python3'],
    for: 'python',
    why: 'runs the project',
    ids: { winget: 'Python.Python.3.13', scoop: 'python', brew: 'python', apt: 'python3' },
  },
  {
    name: 'uv',
    commands: ['uv'],
    for: 'python',
    why: 'installs Python packages',
    ids: { winget: 'astral-sh.uv', scoop: 'uv', brew: 'uv' },
  },
];
