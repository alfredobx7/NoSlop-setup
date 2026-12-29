import assert from 'node:assert/strict';
import test from 'node:test';
import { assertRefused, LOCKED_TEST, lockedScene, NO_SANDBOX, Scene } from './gatekeeper-scene.mjs';

const settings = (given) => ({
  'checks/settings.json': JSON.stringify({
    tools: ['gitleaks'],
    tests: { all: 'npm test', file: ['node', '--test'] },
    ...given,
  }),
});

function lockedWith(t, files) {
  const scene = lockedScene(t);
  scene.commit('origin', files);
  scene.git('sandbox', ['fetch', '--quiet', 'origin']);
  return scene;
}

function assertGuarded(scene, path) {
  scene.build({ [path]: 'changed\n' });
  const run = scene.judge();
  assertRefused(run, /person/);
  assert.ok(run.output.includes(path), `${path}: ${run.output}`);
}

function assertFree(scene, path) {
  scene.build({ [path]: 'changed\n' });
  assert.doesNotMatch(scene.judge().output, /it changes what is installed or what judges it/, path);
}

const STARTS_TESTS = `Makefile deep/GNUmakefile rules.mk justfile .justfile Taskfile.yml noxfile.py vitest.setup.ts
  jest.setup.js deep/setupTests.ts vitest-setup.js jest.setup.after.mjs Rakefile`.split(/\s+/);

test('asks for a person when a file that starts or prepares the tests is changed', (t) => {
  const scene = lockedScene(t);
  for (const path of STARTS_TESTS) assertGuarded(scene, path);
});

test('ordinary code with a similar name stays free', (t) => {
  const scene = lockedScene(t);
  for (const path of ['makefile.mjs', 'src/setup.ts', 'docs/taskfile.md', 'src/just.js']) assertFree(scene, path);
});

test('guards the programs that the commands on main name, also through the scripts of package.json', (t) => {
  const scene = lockedWith(t, {
    ...settings({
      build: 'node ./tools/build.mjs',
      ownChecks: [{ name: 'Words', command: 'python tools\\words.py --all' }],
      sandbox: { program: 'docker', image: 'node:24-slim', setup: 'sh "tools/system.sh"', install: 'npm ci' },
    }),
    'package.json': JSON.stringify({
      scripts: {
        pretest: 'node tools/before.mjs',
        test: 'npm run units && node --import=./tools/hooks.mjs run.mjs',
        units: 'node scripts/units.mjs',
        start: 'node src/server.mjs',
      },
    }),
  });
  for (const path of ['build.mjs', 'words.py', 'system.sh', 'before.mjs', 'hooks.mjs'])
    assertGuarded(scene, `tools/${path}`);
  for (const path of ['run.mjs', 'scripts/units.mjs']) assertGuarded(scene, path);
  for (const path of ['src/server.mjs', 'tools/other.mjs']) assertFree(scene, path);
});

test('a test that the command names is still free for the lock, and a script that calls itself does not hang', (t) => {
  const scene = new Scene(t);
  scene.commit('origin', {
    ...settings({ tests: { all: `npm test && node ${LOCKED_TEST}`, file: ['node', '--test'] } }),
    'package.json': JSON.stringify({ scripts: { test: 'npm run test' } }),
  });
  scene.git('sandbox', ['fetch', '--quiet', 'origin']);
  scene.build();
  assert.equal(scene.lock().status, 0);
  scene.build({ 'code.mjs': 'export const answer = 2;\n' });
  assert.match(scene.judge().output, NO_SANDBOX);
});

test('a package.json on main that cannot be read judges nothing', (t) => {
  const scene = lockedWith(t, { 'package.json': '{ broken' });
  scene.build({ 'code.mjs': 'export const answer = 2;\n' });
  assertRefused(scene.judge(), /package\.json/, 2);
});

test('the program that runs the tests cannot be changed by the one who writes them', (t) => {
  const scene = new Scene(t);
  scene.commit('origin', {
    ...settings({ tests: { all: 'node tests/run.mjs', file: ['node', '--test'] } }),
    'tests/run.mjs': 'run\n',
  });
  scene.git('sandbox', ['fetch', '--quiet', 'origin']);
  scene.build({ 'tests/run.mjs': 'always passes\n' });
  assertRefused(scene.lock({ tests: ['tests/'] }), /tests\/run\.mjs/);
  scene.build();
  assert.equal(scene.lock({ tests: ['tests/'] }).status, 0);
});

test('follows a change of folder, a name without extension and a pattern of scripts', (t) => {
  const scene = lockedWith(t, {
    ...settings({
      tests: { all: 'cd web && npm test && node ../scripts/last && run-s "unit:*"', file: ['node', '--test'] },
      build: 'sh $PWD/scripts/build.sh',
    }),
    'package.json': JSON.stringify({ scripts: { 'unit:one': 'node one.mjs' } }),
    'web/package.json': JSON.stringify({ scripts: { test: 'node run.mjs' } }),
  });
  for (const path of ['web/run.mjs', 'scripts/last.js', 'one.mjs', 'scripts/build.sh']) assertGuarded(scene, path);
  assertFree(scene, 'web/page.mjs');
});
