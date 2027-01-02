import assert from 'node:assert/strict';
import test from 'node:test';
import { planFiles } from '../skills/noslop-setup/scripts/project-files.mjs';
import { hasNothingToRun } from '../skills/noslop-setup/templates/shared/checks/nothing-to-run.mjs';
import { createProject } from './temporary-project.mjs';

const PLAN = {
  kinds: ['web'],
  tools: ['biome', 'ast-grep'],
  hooks: [],
  agents: [],
  sandbox: 'docker',
  tests: 'pnpm test',
  'test-file': 'pnpm vitest run',
  build: 'pnpm build',
  'own-check': [],
};

function planned(t, files, more) {
  const project = createProject(t, { 'README.md': 'Hello\n', ...files }).folder;
  return Object.fromEntries(planFiles({ ...PLAN, project, ...more }).map(({ file, change }) => [file, change]));
}

for (const files of [{}, { 'package.json': '{"private":true}\n', 'pnpm-lock.yaml': '' }]) {
  test(`a copy never changes the package list of the project: ${Object.keys(files).join(', ') || 'none'}`, (t) => {
    const plan = planned(t, files, { isCopy: true });
    for (const file of ['package.json', 'pnpm-workspace.yaml', '.gitignore']) assert.equal(plan[file], undefined, file);
    assert.deepEqual(Object.keys(JSON.parse(plan['checks/tools.json'](null)).npm), ['@biomejs/biome', '@ast-grep/cli']);
  });
}

test('a shared setup still lists its tools in the package list', (t) => {
  const plan = planned(t, { 'package.json': '{"private":true}\n' });
  assert.ok(JSON.parse(plan['package.json']('{}')).devDependencies['@biomejs/biome']);
  assert.ok(plan['.gitignore']);
  assert.equal(plan['checks/tools.json'], undefined);
});

test('a copy of an empty project is ready for the first package list', (t) => {
  const settings = JSON.parse(planned(t, {}, { isCopy: true })['checks/settings.json'](null));
  assert.equal(settings.startsEmpty, true);
  assert.equal(settings.tests.all, 'pnpm test');
  assert.equal(settings.sandbox.install, 'if [ -f package.json ]; then pnpm install --frozen-lockfile; fi');
});

for (const [name, files, more] of [
  ['a package list in a folder', { 'app/package.json': '{}' }, { isCopy: true }],
  ['a package list', { 'package.json': '{}' }, { isCopy: true }],
  ['a shared setup', {}, {}],
  ['only Python', {}, { isCopy: true, kinds: ['python'], tools: ['ruff'] }],
]) {
  test(`the tests are never left out with ${name}`, (t) => {
    const settings = JSON.parse(planned(t, files, more)['checks/settings.json'](null));
    assert.equal(settings.startsEmpty, undefined);
  });
}

test('a project with Python keeps its own image while it has no package.json', (t) => {
  const plan = planned(t, { 'uv.lock': '' }, { isCopy: true, kinds: ['python', 'web'] });
  assert.match(JSON.parse(plan['checks/settings.json'](null)).sandbox.image, /astral-sh\/uv/);
});

const SETUP = ['checks/check.mjs', '.claude/settings.json', '.gitignore', 'biome.json', 'AGENTS.md', 'docs/project.md'];

test('only settings and documents have nothing to run, and only in a project that started empty', () => {
  assert.equal(hasNothingToRun({ startsEmpty: true }, SETUP), true);
  assert.equal(hasNothingToRun({}, SETUP), false);
  for (const file of [
    'a.test.js',
    'src/a.ts',
    'index.html',
    'package.json',
    'app/package.json',
    'a.py',
    'docs/a.js',
    'src/a.md',
    '.github/a.yml',
  ]) {
    assert.equal(hasNothingToRun({ startsEmpty: true }, [...SETUP, file]), false, file);
  }
});

for (const [name, files, state, green] of [
  ['without code says that they did not run', {}, 'skipped', true],
  ['with a red test and no package list is red', { 'a.test.mjs': 'throw new Error();\n' }, 'failed', false],
]) {
  test(`the whole check of an empty project ${name}`, (t) => {
    const settings = {
      base: 'main',
      tools: [],
      hooks: [],
      ownChecks: [{ name: 'Own', command: 'node --version' }],
      tests: { all: 'node --test', file: ['node', '--test'] },
      startsEmpty: true,
    };
    const project = createProject(t, { 'checks/settings.json': JSON.stringify(settings) });
    project.commit('Start');
    project.git('switch', '--quiet', '--create', 'feature');
    for (const [file, text] of Object.entries({ 'README.md': 'Hello\n', ...files })) project.write(file, text);
    project.commit('Change');
    const { status, output } = project.runCheck('check.mjs', {}, '--no-new-test', 'Only a try');
    assert.equal(status === 0, green, output);
    assert.match(output, state === 'skipped' ? /Tests .*no code yet/ : /Tests .*exit code 1/);
  });
}
