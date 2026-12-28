import assert from 'node:assert/strict';
import { chmodSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseToml } from '../skills/noslop-setup/templates/shared/checks/environment/toml.mjs';
import { createWithFiles, minimalSettings, openEnvironment } from './environment-dashboard.mjs';
import { createProtectedProject } from './walk-the-flow.mjs';

const CODE = { 'start.js': 'export const start = 1;\n' };
const LINT = 'Lint, JavaScript and TypeScript';
const installed = (version) => JSON.stringify({ version });
const command = (text) => ({ type: 'command', command: text });

for (const [how, change] of [
  ['commented out', (text) => text.replace('exec node', '# exec node')],
  ['after an exit', (text) => text.replace('exec node', 'exit 0\nexec node')],
]) {
  test(`a git hook of ours is a problem when the line that starts the checks is ${how}`, async (t) => {
    const project = createProtectedProject(t, { hooks: 'check-push', agents: 'codex' });
    project.write('.git/hooks/pre-push', change(project.read('.git/hooks/pre-push')));
    chmodSync(join(project.folder, '.git/hooks/pre-push'), 0o755);
    const { find } = await openEnvironment(t, project);
    assert.equal(find('Git hooks', 'pre-push').state, 'failed');
    assert.match(find('Git hooks', 'pre-push').summary, /does not start the checks/);
    assert.equal(find('NoSlop hooks', 'check-push').state, 'failed');
  });
}

test('a hook in a shape that the agent does not read is not shown as working', async (t) => {
  const project = createWithFiles(t, {
    'checks/settings.json': minimalSettings({ hooks: ['no-bypass'] }),
    '.claude/settings.json': {
      hooks: { PreToolUse: [{ matcher: 'Bash|Edit', ...command('node checks/hooks/claude-hook.mjs') }] },
    },
  });
  const { inGroup, find } = await openEnvironment(t, project);
  assert.equal(inGroup('Claude Code')[0].state, 'warned');
  assert.equal(find('NoSlop hooks', 'no-bypass').state, 'failed');
});

for (const [matcher, state] of [
  ['Bash', 'failed'],
  ['Bash|Edit', 'passed'],
]) {
  test(`no-bypass with the matcher ${matcher} is ${state}, because it stops commands and edits`, async (t) => {
    const project = createWithFiles(t, {
      'checks/settings.json': minimalSettings({ hooks: ['no-bypass'] }),
      'checks/hooks/claude-hook.mjs': '\n',
      '.claude/settings.json': {
        hooks: { PreToolUse: [{ matcher, hooks: [command('node checks/hooks/claude-hook.mjs')] }] },
      },
    });
    const { find } = await openEnvironment(t, project);
    assert.equal(find('NoSlop hooks', 'no-bypass').state, state);
  });
}

test('a missing script is found with every way to write its path', async (t) => {
  const commands = [
    '"$CLAUDE_PROJECT_DIR"/hooks/gone.sh',
    'node hooks/gone.mjs',
    'node "$CLAUDE_PROJECT_DIR"/hooks/here.mjs',
    'node hooks/here.mjs',
    'npx @scope/tool',
  ];
  const project = createWithFiles(t, {
    'hooks/here.mjs': '\n',
    '.claude/settings.json': { hooks: { Stop: [{ hooks: commands.map(command) }] } },
  });
  const { inGroup } = await openEnvironment(t, project, {
    '.claude/settings.json': { hooks: { Stop: [{ hooks: [command('node hooks/unknown.mjs')] }] } },
  });
  assert.deepEqual(
    inGroup('Claude Code').map(({ state }) => state),
    ['failed', 'failed', 'passed', 'passed', 'passed', 'passed'],
  );
});

test('when a file could not be read, the page does not say that there is no tool', async (t) => {
  const project = createWithFiles(t, { ...CODE, 'package.json': '{ "devDependencies": { "eslint": "^9.0.0", } }' });
  const { find } = await openEnvironment(t, project);
  assert.equal(find('No tool found', LINT).state, 'warned');
  assert.match(find('No tool found', LINT).summary, /Not known, because package\.json could not be read/);
});

test('a language that Biome skips is not shown as checked, and rules that cannot run are not on', async (t) => {
  const files = { ...CODE, 'style.css': 'a { color: red; }\n', 'rules/one.grit': 'engine biome(1.0)\n' };
  const settings = { plugins: ['./rules/one.grit'], javascript: { linter: { enabled: false } } };
  const open = async (biome, isInstalled) => {
    const project = createWithFiles(t, { ...files, '.gitignore': 'node_modules/\n', 'biome.json': biome });
    if (isInstalled) {
      project.write('node_modules/@biomejs/biome/package.json', installed('2.6.11'));
    }
    return openEnvironment(t, project);
  };
  const one = await open(settings, true);
  assert.equal(one.find(LINT, 'Biome').state, 'skipped');
  assert.match(one.find(LINT, 'Biome').summary, /turned off for javascript in biome\.json/);
  assert.doesNotMatch(one.find('Lint, CSS', 'Biome').summary, /turned off/);
  assert.equal(one.find('Rules for Biome', 'rules/one.grit').state, 'passed');
  const off = await open({ ...settings, linter: { enabled: false } }, true);
  assert.equal(off.find('Rules for Biome', 'rules/one.grit').state, 'skipped');
  const missing = await open(settings, false);
  assert.equal(missing.find('Rules for Biome', 'rules/one.grit').state, 'failed');
});

test('types of a split project are not said to run at every commit', async (t) => {
  const settings = minimalSettings({ tools: ['typescript'], hooks: ['check-commit'] });
  const open = async (tsconfig) => {
    const project = createProtectedProject(t, { hooks: 'check-commit', agents: 'codex' });
    project.write('start.ts', 'export const start = 1;\n');
    project.write('tsconfig.json', JSON.stringify(tsconfig));
    project.write('checks/settings.json', settings);
    return (await openEnvironment(t, project)).find('Types, TypeScript', 'TypeScript').summary;
  };
  assert.match(await open({}), /Runs at every commit/);
  assert.match(await open({ references: [{ path: './a' }] }), /Runs only when someone starts/);
});

test('a broken TOML file is refused, and a right one is read', () => {
  const broken = ['a = foo', 'a = "open', 'a = 1\na = 2', '[a]\n[a]', '[[a]]\n[a]', 'a = 1 2'];
  for (const text of broken) {
    assert.throws(() => parseToml(text), /does not understand line/, text);
  }
  const text =
    'long = 224_617.445_991_228\nlonger = 1e1_0\nday = 2024-01-02T03:04:05Z\nalso = 2024-01-02 03:04:05\nbig = 1e6\nhex = 0xff\nno = -inf\n[a.b]\nc = 1\n[a]\nd.e = 2\nd.f = 3\n[[x]]\n[[x]]\n[x.y]\n';
  const read = parseToml(text);
  assert.equal(read.a.b.c, 1);
  assert.equal(read.a.d.f, 3);
  assert.equal(read.x.length, 2);
});

test('a script that is there is found, whatever stands around its path', async (t) => {
  const commands = [
    'PYTHONPATH=src/lib python hooks/here.py',
    'NODE_OPTIONS=--import=./hooks/gone.mjs node hooks/here.js',
    'node hooks/here',
    'bun hooks/typed',
    'node "%SOME_FOLDER%/hooks/gone.mjs"',
    'FOO=a/b node hooks/gone.mjs',
    ...(process.platform === 'win32' ? ['.venv/Scripts/python hooks/here.py'] : []),
  ];
  const project = createWithFiles(t, {
    'hooks/here.js': '\n',
    'hooks/here.py': '\n',
    'hooks/typed.ts': '\n',
    '.venv/Scripts/python.exe': '\n',
    '.claude/settings.json': { hooks: { Stop: [{ hooks: commands.map(command) }] } },
  });
  const { inGroup } = await openEnvironment(t, project);
  assert.deepEqual(
    inGroup('Claude Code')
      .filter(({ state }) => state !== 'passed')
      .map(({ summary }) => summary),
    ['Does not run, because hooks/gone.mjs does not exist. FOO=a/b node hooks/gone.mjs'],
  );
});

test('a git hook of the user is ours, not ours or not known, and never guessed', async (t) => {
  const start = 'node checks/hooks/git-hook.mjs pre-push "$@"\n';
  const cases = [
    [`npx lint-staged\n${start}`, 'passed', /^From NoSlop/, 'passed'],
    [`exec ${start}`, 'passed', /^From NoSlop/, 'passed'],
    ['# replaces git-hook.mjs\necho mine\n', 'passed', /^Not from NoSlop/, 'failed'],
    [`if [ -n "$CI" ]; then\nexit 0\nfi\n${start}`, 'warned', /cannot tell/, 'warned'],
    [`[ $# -gt 0 ] && ${start}`, 'warned', /cannot tell/, 'warned'],
    [`echo "run ${start.trim()}"\n`, 'warned', /cannot tell/, 'warned'],
  ];
  for (const [text, state, summary, chosen] of cases) {
    const project = createWithFiles(t, { 'checks/settings.json': minimalSettings({ hooks: ['check-push'] }) });
    project.write('.git/hooks/pre-push', `#!/bin/sh\n${text}`);
    chmodSync(join(project.folder, '.git/hooks/pre-push'), 0o755);
    const { find } = await openEnvironment(t, project);
    assert.equal(find('Git hooks', 'pre-push').state, state, text);
    assert.match(find('Git hooks', 'pre-push').summary, summary, text);
    assert.equal(find('NoSlop hooks', 'check-push').state, chosen, text);
  }
});

test('a hook that is missing is named, and one that is unclear is not called missing', async (t) => {
  const project = createWithFiles(t, { 'checks/settings.json': minimalSettings({ hooks: ['check-commit'] }) });
  project.write('.git/hooks/pre-commit', '#!/bin/sh\n[ $# -gt 9 ] || node checks/hooks/git-hook.mjs pre-commit\n');
  chmodSync(join(project.folder, '.git/hooks/pre-commit'), 0o755);
  const { state, summary } = (await openEnvironment(t, project)).find('NoSlop hooks', 'check-commit');
  assert.equal(state, 'failed');
  assert.match(summary, /No hook of ours for pre-merge-commit in/);
});
