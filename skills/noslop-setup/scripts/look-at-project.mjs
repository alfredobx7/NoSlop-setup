import '../templates/shared/checks/installed-programs.mjs';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { describeEnvironment } from './environment.mjs';

const AGENT_FOLDERS = /^\.(claude|agents|cursor|grok|opencode)\//;
const CODE = {
  'JavaScript, CSS or HTML (web)': /\.([cm]?jsx?|css|html)$/,
  'TypeScript (typescript)': /(?<!\.d)\.([cm]?ts|tsx)$/,
  'Python (python)': /\.py$/,
};
const CONFIGS = {
  'Linters and formatters':
    /(^|\/)(\.?eslint(rc)?[^/]*\.(js|mjs|cjs|json|ya?ml|ts)|\.eslintrc|\.prettierrc[^/]*|prettier\.config\.[^/]+|biome\.jsonc?|\.?ruff\.toml|\.flake8|\.pylintrc|mypy\.ini|\.pre-commit-config\.ya?ml|sgconfig\.yml|\.stylelintrc[^/]*|pyproject\.toml)$/,
  'Lint rules of its own': /(^|\/)(lint|linting|eslint-rules|lint-rules)\/[^/]+\.(py|[cm]?[jt]s)$/,
  Types: /(^|\/)(tsconfig[^/]*\.json|pyrightconfig\.json)$/,
  Packages:
    /(^|\/)(package\.json|pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|requirements[^/]*\.txt|uv\.lock|poetry\.lock)$/,
  Tests: /(^|\/)(test_[^/]+\.py|[^/]+_test\.py|[^/]+\.(test|spec)\.[cm]?[jt]sx?|test[^/]*\.[cm]?js)$/,
  'Instructions for agents': /(^|\/)(AGENTS|CLAUDE|GEMINI)\.md$/,
};
const MOST_NAMES = 12;

const { values } = parseArgs({ options: { project: { type: 'string', default: '.' } } });
const project = resolve(values.project);
const git = (...args) => {
  try {
    return execFileSync('git', args, {
      cwd: project,
      encoding: 'utf8',
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 2 ** 28,
    }).trim();
  } catch {
    return '';
  }
};

const show = (names) =>
  names.length === 0
    ? 'none'
    : `${names.slice(0, MOST_NAMES).join(', ')}${names.length > MOST_NAMES ? ` and ${names.length - MOST_NAMES} more` : ''}`;
const hooksIn = (folder) =>
  existsSync(folder)
    ? readdirSync(folder).filter((name) => /^(pre|post|commit|prepare)-/.test(name) && !name.endsWith('.sample'))
    : [];

function readTracked(file) {
  try {
    return readFileSync(join(project, file), 'utf8');
  } catch {
    return '';
  }
}

function describeHooks() {
  const turnedOn = git('config', 'core.hooksPath');
  const active = resolve(project, turnedOn || join(git('rev-parse', '--git-common-dir') || '.git', 'hooks'));
  const folders = ['.githooks', '.husky', 'hooks', 'git-hooks'].filter(
    (folder) => hooksIn(join(project, folder)).length > 0,
  );
  return [
    `  Git reads hooks from: ${turnedOn || '.git/hooks'} (${show(hooksIn(active))})`,
    ...folders.map(
      (folder) =>
        `  ${folder}: ${show(hooksIn(join(project, folder)))}${`${active}${sep}`.startsWith(`${resolve(project, folder)}${sep}`) ? '' : ', but NOT turned on'}`,
    ),
  ];
}

function describeScripts(files) {
  return files
    .filter((file) => /(^|\/)package\.json$/.test(file))
    .flatMap((file) => {
      try {
        return Object.entries(JSON.parse(readFileSync(join(project, file), 'utf8')).scripts ?? {}).map(
          ([name, command]) => `  ${file} ${name}: ${command}`,
        );
      } catch {
        return [`  ${file} could not be read`];
      }
    });
}

function settingsInside(files) {
  const path = join(project, 'pyproject.toml');
  const tools = files.includes('pyproject.toml')
    ? [...new Set([...readFileSync(path, 'utf8').matchAll(/^\[tool\.([\w-]+)/gm)].map(([, name]) => name))]
    : [];
  return tools.length > 0 ? [`Settings inside pyproject.toml: ${tools.join(', ')}`, ''] : [];
}

if (!git('rev-parse', '--show-toplevel')) {
  console.error(`${project} is not a git repository.`);
  process.exitCode = 1;
} else {
  const files = git('-c', 'core.quotePath=false', 'ls-files')
    .split('\n')
    .filter((file) => file && !AGENT_FOLDERS.test(file));
  const matching = (pattern) => files.filter((file) => pattern.test(file));
  const waiting = git('status', '--porcelain').split('\n').filter(Boolean).length;
  console.log(
    [
      `Branch ${git('branch', '--show-current') || '(none)'}, ${waiting} uncommitted files${waiting > 0 ? '. Ask the user to commit or save them first.' : ''}`,
      '',
      'Code:',
      ...Object.entries(CODE).map(([name, pattern]) => `  ${name}: ${matching(pattern).length} files`),
      '',
      ...describeEnvironment(files, readTracked),
      '',
      'Details:',
      ...Object.entries(CONFIGS).map(([name, pattern]) => `${name}: ${show(matching(pattern))}`),
      '',
      'Git hooks:',
      ...describeHooks(),
      '',
      'Commands in package.json:',
      ...(describeScripts(files).length > 0 ? describeScripts(files) : ['  none']),
      '',
      ...settingsInside(files),
      `Packages installed: ${['node_modules', '.venv', 'venv'].filter((folder) => existsSync(join(project, folder))).join(', ') || 'no. Install them before the checks, or types give false errors.'}`,
    ].join('\n'),
  );
}
