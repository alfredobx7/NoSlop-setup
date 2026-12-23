import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { test } from 'node:test';
import {
  createWithFiles,
  minimalSettings,
  openEnvironment,
  putFirstInPath,
  useVariables,
} from './environment-dashboard.mjs';

const installed = (version) => JSON.stringify({ version });
const SCRIPT = 'src/start.js';

test('a tool shows where it was found, its versions and what starts it', async (t) => {
  const project = createWithFiles(t, {
    '.gitignore': 'node_modules/\n',
    [SCRIPT]: 'export const start = 1;\n',
    'package.json': { scripts: { lint: 'eslint .' }, devDependencies: { eslint: '^9.0.0', vitest: '^3.0.0' } },
    'eslint.config.js': 'export default ["my own rules"];\n',
  });
  project.write('node_modules/eslint/package.json', installed('9.7.1'));
  const { find } = await openEnvironment(t, project);
  const eslint = find('Lint, JavaScript and TypeScript', 'ESLint');
  assert.equal(eslint.state, 'passed');
  assert.equal(eslint.version, '9.7.1');
  assert.match(eslint.summary, /Its command is in package\.json\. Wants \^9\.0\.0/);
  assert.match(eslint.body, /my own rules/);
  assert.match(eslint.body, /9\.7\.1 in node_modules\/eslint\/package\.json/);
  assert.equal(find('Tests, JavaScript and TypeScript', 'Vitest').state, 'failed');
  assert.equal(find('No tool found', 'Formatting, JavaScript, TypeScript and CSS').state, 'skipped');
});

test('a tool that the checks use is on when it is installed, and a problem when it is not', async (t) => {
  const project = createWithFiles(t, {
    [SCRIPT]: 'export const start = 1;\n',
    'biome.json': { plugins: ['./rules/no-timers.grit', './rules/gone.grit'], formatter: { enabled: false } },
    'rules/no-timers.grit': 'engine biome(1.0)\n',
    'sgconfig.yml': 'ruleDirs:\n  - lint/rules # ours\n  - empty\n',
    'lint/rules/no-todo.yml':
      'id: no-todo\nlanguage: js\nseverity: error\nmessage: >-\n  Finish it\n  now.\n---\nid: quiet\nseverity: off\n',
    'checks/settings.json': minimalSettings({
      tools: ['biome', 'biome-format', 'ast-grep'],
      ownChecks: [{ name: 'Links', command: 'node links.mjs' }],
      mostMinutes: 12,
      sandbox: { program: 'docker', image: 'node:22-slim' },
    }),
  });
  project.write('.git/info/exclude', 'node_modules/\n');
  project.write('node_modules/@biomejs/biome/package.json', installed('2.6.11'));
  const { find } = await openEnvironment(t, project);
  const biome = find('Lint, JavaScript and TypeScript', 'Biome');
  assert.equal(biome.state, 'passed');
  assert.equal(biome.version, '2.6.11');
  const runner = find('Tests, JavaScript and TypeScript', "Node's test runner");
  assert.equal(runner.version, process.versions.node);
  assert.match(runner.body, /in node --version\n/);
  assert.match(biome.summary, /Runs only when someone starts node checks\/check\.mjs/);
  const formatter = find('Formatting, JavaScript, TypeScript and CSS', 'Biome');
  assert.equal(formatter.state, 'failed');
  assert.match(formatter.summary, /The formatter is turned off in biome\.json/);
  const astGrep = find('Rule against comments', 'ast-grep');
  assert.equal(astGrep.state, 'failed');
  assert.match(astGrep.summary, /not installed/);
  assert.match(find('Rules for ast-grep', 'no-todo').summary, /Severity error\. Finish it now\./);
  assert.equal(find('Rules for ast-grep', 'quiet').state, 'skipped');
  assert.equal(find('Rules for ast-grep', 'empty').state, 'failed');
  assert.equal(find('Rules for Biome', 'rules/no-timers.grit').state, 'passed');
  assert.equal(find('Rules for Biome', 'rules/gone.grit').state, 'failed');
  assert.match(find('Own checks', 'Links').summary, /node links\.mjs/);
  assert.equal(find('Settings of the checks', 'Longest time').summary, '12');
  assert.equal(find('Settings of the checks', 'Sandbox').summary, 'docker, node:22-slim');
  assert.match(find('Settings of the checks', 'Compared with').summary, /origin\/main \(the usual value\)/);
  assert.equal(find('Settings of the checks', 'Build').state, 'skipped');
});

test('tools that only the checks use are read from their own folder', async (t) => {
  const project = createWithFiles(t, {
    'checks/settings.json': minimalSettings({ tools: ['ast-grep'] }),
    'checks/tools.json': { npm: { '@ast-grep/cli': '0.51.4' }, python: { ruff: '0.9.0' } },
  });
  project.write('.git/noslop/tools/node_modules/@ast-grep/cli/package.json', installed('0.51.4'));
  const { find } = await openEnvironment(t, project);
  assert.equal(find('checks/tools.json', '@ast-grep/cli').version, '0.51.4');
  assert.equal(find('Rule against comments', 'ast-grep').version, '0.51.4');
  assert.equal(find('checks/tools.json', 'ruff').state, 'failed');
  assert.match(find('checks/tools.json', 'ruff').summary, /Run node checks\/install-tools\.mjs/);
});

test('the version of a program is never asked from the project folder', async (t) => {
  const project = createWithFiles(t, { 'package.json': { packageManager: 'pnpm@9.0.0; touch started' } });
  const names = ['gitleaks', 'pnpm', ...(process.platform === 'win32' ? ['git'] : [])];
  for (const name of names) {
    project.write(`bin/${name}`, `#!/bin/sh\ntouch "${project.folder}/started"\necho 0.0.1\n`);
    project.write(`bin/${name}.cmd`, `@echo off\r\necho x> "${project.folder}\\started"\r\necho 0.0.1\r\n`);
    chmodSync(join(project.folder, 'bin', name), 0o755);
  }
  putFirstInPath(t, join(project.folder, 'bin'));
  const { find, inGroup } = await openEnvironment(t, project);
  assert.match(find('Programs', 'git').version, /^\d+\.\d+/);
  assert.equal(existsSync(join(project.folder, 'started')), false);
  assert.equal(
    inGroup('Programs').some(({ version }) => version === '0.0.1'),
    false,
  );
});

function pathWithout(t, names) {
  const folders = process.env.PATH.split(delimiter);
  const placeOf = (folder, name) => ['', '.exe', '.cmd'].map((end) => join(folder, `${name}${end}`)).find(existsSync);
  const without = folders.filter((folder) => !names.some((name) => placeOf(folder, name)));
  if (process.platform !== 'win32') {
    const onlyGit = mkdtempSync(join(tmpdir(), 'noslop-git-'));
    t.after(() => rmSync(onlyGit, { recursive: true, force: true }));
    symlinkSync(folders.map((folder) => placeOf(folder, 'git')).find(Boolean), join(onlyGit, 'git'));
    without.unshift(onlyGit);
  }
  return [...without, dirname(process.execPath)].join(delimiter);
}

test('a program that is missing is a problem only when the checks need it', async (t) => {
  const project = createWithFiles(t, { '.nvmrc': '22\n', 'checks/settings.json': minimalSettings() });
  useVariables(t, { PATH: pathWithout(t, ['gitleaks', 'gh']) });
  const { find } = await openEnvironment(t, project);
  assert.equal(find('Programs', 'gitleaks').state, 'failed');
  assert.match(find('Programs', 'gitleaks').summary, /Not installed on this computer, but the checks need it/);
  assert.equal(find('Programs', 'GitHub CLI').state, 'skipped');
  assert.equal(find('Programs', 'Node.js').version, process.versions.node);
  assert.match(find('Programs', 'Node.js').summary, /The project asks for 22 \(\.nvmrc\)/);
});

test('files with secrets are named and never opened, and MCP servers show only their names', async (t) => {
  const project = createWithFiles(t, {
    '.gitignore': '.env\n.env.local\n',
    '.env.example': 'KEY=from-the-example\n',
    '.env.production': 'KEY=from-production\n',
    '.mcp.json': {
      mcpServers: {
        tracker: { command: 'run-it', args: ['arg-secret'], env: { TOKEN: 'env-secret' }, url: 'https://url-secret' },
      },
    },
  });
  project.write('.env', 'KEY=from-env\n');
  const { find, text } = await openEnvironment(t, project);
  assert.equal(find('.env files', '.env').state, 'passed');
  assert.equal(find('.env files', '.env.example').state, 'passed');
  assert.equal(find('.env files', '.env.production').state, 'failed');
  assert.match(find('.env files', '.env.production').summary, /Git does not ignore this file/);
  assert.equal(find('MCP servers in the project', 'tracker').state, 'passed');
  assert.doesNotMatch(text, /from-env|from-production|from-the-example|arg-secret|env-secret|url-secret|run-it/);
});

test('instructions, skills, workflows and alerts are listed', async (t) => {
  const project = createWithFiles(t, {
    'AGENTS.md': 'Be kind.\n',
    '.claude/skills/bake/SKILL.md': 'Bake.\n',
    '.agents/skills/bake/SKILL.md': 'Bake.\n',
    '.claude/skills/not-a-skill/notes.md': 'Nothing.\n',
    '.github/workflows/ci.yml': 'name: "Build it"\non: push\n',
    '.github/dependabot.yml': 'version: 2\n',
  });
  const { find, inGroup } = await openEnvironment(t, project);
  assert.match(find('Instructions for agents', 'AGENTS.md').body, /Be kind/);
  assert.deepEqual(
    inGroup('Skills in the project').map(({ name, summary }) => [name, summary]),
    [['bake', 'In .claude/skills/bake and .agents/skills/bake']],
  );
  assert.equal(find('Workflows on GitHub', 'Build it').summary, '.github/workflows/ci.yml');
  assert.equal(find('Alerts about unsafe packages', 'Dependabot').state, 'passed');
});
