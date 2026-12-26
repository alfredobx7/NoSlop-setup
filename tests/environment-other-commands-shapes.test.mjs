import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseYaml } from '../skills/noslop-setup/templates/shared/checks/environment/other-commands/yaml-tree.mjs';
import { createWithFiles, openEnvironment } from './environment-dashboard.mjs';

const OTHER = 'Other checks in the project';
const HOOK_TOOLS = 'What the hook tools run';
const MANY_SPACES = ' '.repeat(100_000);
const namesIn = (rows) => rows.map(({ name }) => name).sort();

test('a space before the colon is not a part of the key', async (t) => {
  const workflow = 'jobs :\n  one :\n    steps :\n      - name : Test\n        run : node x.mjs\n';
  const project = createWithFiles(t, { '.github/workflows/ci.yml': workflow });
  const { inGroup } = await openEnvironment(t, project);
  assert.deepEqual(namesIn(inGroup(OTHER)), ['Test']);
});

test('a wrong shape of scripts keeps the hook rows, with one row for the file', async (t) => {
  const project = createWithFiles(t, {
    'package.json': {
      scripts: ['node check.mjs'],
      'simple-git-hooks': { 'pre-push': 'node push.mjs' },
      'lint-staged': { '*.css': 'node styles.mjs' },
    },
    'packages/broken/package.json': '{ "scripts": ',
  });
  const { rows, inGroup } = await openEnvironment(t, project);
  assert.deepEqual(namesIn(inGroup(HOOK_TOOLS)), ['node push.mjs', 'node styles.mjs']);
  for (const file of ['package.json', 'packages/broken/package.json']) {
    const found = rows.filter(({ group, name }) => name === file && [OTHER, HOOK_TOOLS].includes(group));
    assert.deepEqual(
      found.map(({ state }) => state),
      ['warned'],
      file,
    );
  }
});

test('a line with very many spaces is read', () => {
  assert.equal(parseYaml(`run: a${MANY_SPACES}b`).run, `a${MANY_SPACES}b`);
  assert.equal(parseYaml(`run:${MANY_SPACES}x\u2028y`).run, 'x\u2028y');
  assert.equal(parseYaml(`run: a${MANY_SPACES}# note`).run, 'a');
  assert.deepEqual(parseYaml(`run: [a${MANY_SPACES}b]`).run, [`a${MANY_SPACES}b`]);
  assert.throws(() => parseYaml(`run: [a${MANY_SPACES}#]`));
  assert.throws(() => parseYaml(`run: [a]${MANY_SPACES}b`));
});

test('a script is hidden only when the script that it starts is seen', async (t) => {
  const scripts = {
    'check:hidden-script': 'npm run styles',
    styles: 'node styles.mjs',
    'check:known': 'npm run styles-known',
    'styles-known': 'eslint .',
    'check:named': 'npm run check:own',
    'check:own': 'node own.mjs',
    'check:both': 'npm run check:own && npm run styles',
  };
  const project = createWithFiles(t, { 'package.json': { scripts } });
  const { inGroup } = await openEnvironment(t, project);
  assert.deepEqual(namesIn(inGroup(OTHER)), ['check:both', 'check:hidden-script', 'check:own']);
});

test('anchors, tags, tabs and the same key twice give a row that says so', async (t) => {
  const files = {
    'anchor.yml': 'jobs: &all\n  one:\n    steps: []\n',
    'tag.yml': 'jobs: !own\n  one:\n    steps: []\n',
    'tab.yml': 'jobs:\n\tone:\n\t\tsteps: []\n',
    'twice.yml': 'jobs:\n  one:\n    steps: []\njobs :\n  two:\n    steps: []\n',
  };
  const paths = Object.entries(files).map(([file, text]) => [`.github/workflows/${file}`, text]);
  const { rows } = await openEnvironment(t, createWithFiles(t, Object.fromEntries(paths)));
  for (const [path] of paths) {
    const found = rows.find(({ name }) => name === path);
    assert.ok(found?.summary.startsWith('Could not be read'), path);
  }
});
