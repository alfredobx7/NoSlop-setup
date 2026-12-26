import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { GOOD, GREEN, sceneWithChecks } from './gatekeeper-checks-scene.mjs';
import { answer, REVIEWER, reviewScene } from './gatekeeper-reviewer-scene.mjs';
import { assertRefused, lockedScene, NO_SANDBOX, TASK } from './gatekeeper-scene.mjs';

const MORE_THAN_MOST_RUNS = 11;
const PACKAGE_FILES = ['setup.py', 'setup.cfg', 'Pipfile', 'requirements/base.txt', 'app/requirements/dev.in'];

const UNCOUNTED = [
  {
    name: 'a missing sandbox',
    scene: (t) => sceneWithChecks(t, { sandbox: undefined }),
    words: /no "sandbox"/,
    asksForSandbox: true,
  },
  {
    name: 'the sandbox of the builder',
    scene: (t) => sceneWithChecks(t, { gatekeeper: { reviewer: { sandbox: 'box' } } }),
    words: /their own work/,
  },
  {
    name: 'a limit that codex cannot use',
    scene: (t) => {
      const scene = reviewScene(t, { reviewer: { sandbox: REVIEWER, limit: 1 } });
      answer(scene, { entry: { agent: 'codex' } });
      return scene;
    },
    words: /cannot use "limit"/,
  },
];

const assertAsksForSandbox = ({ status, output }, words) => {
  assert.equal(status, 2, output);
  assert.match(output, words);
  assert.match(output, NO_SANDBOX);
};

for (const { name, scene: make, words, asksForSandbox } of UNCOUNTED) {
  test(`does not count ${name} among the runs without a judgement`, (t) => {
    const scene = make(t);
    scene.build(GOOD);
    for (let run = 0; run < MORE_THAN_MOST_RUNS; run += 1) {
      if (asksForSandbox) assertAsksForSandbox(scene.judge(), words);
      else assertRefused(scene.judge(), words, 2);
    }
  });
}

const DENIED_WRITE = `import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const { writeFileSync } = fs;
fs.writeFileSync = (path, data, options) => {
  if (options?.flag === 'wx' && String(path).includes('locks')) {
    throw Object.assign(new Error('access denied'), { code: 'EACCES' });
  }
  return writeFileSync(path, data, options);
};
syncBuiltinESMExports();
`;

test('keeps the file of an earlier run when a new file cannot be written', (t) => {
  const scene = lockedScene(t);
  const lock = scene.memory('locks', `${TASK}.json`);
  const content = readFileSync(lock, 'utf8');
  scene.write('denied.mjs', DENIED_WRITE);
  Object.assign(scene.env, { NODE_OPTIONS: `--import=${pathToFileURL(scene.at('denied.mjs')).href}` });
  const { status, output } = scene.lock();
  assert.notEqual(status, 0, output);
  assert.match(output, /access denied/);
  assert.equal(readFileSync(lock, 'utf8'), content);
});

test('uses no installed packages when another kind of package file is not the one of main', async (t) => {
  const scene = sceneWithChecks(t);
  const onMain = Object.fromEntries(PACKAGE_FILES.map((file) => [file, 'as on main\n']));
  scene.commit('origin', { ...onMain, '.gitignore': 'ignored/\nnode_modules\n' });
  scene.git('sandbox', ['fetch', '--quiet']);
  scene.git('project', ['pull', '--quiet', '--ff-only', 'origin', 'main']);
  scene.write('project/node_modules/needed/index.js', 'module.exports = 1;');
  const good = scene.build(GOOD);
  assertRefused(scene.judge(), GREEN, 2);
  for (const file of PACKAGE_FILES) {
    await t.test(file, () => {
      scene.write(`project/${file}`, 'something else\n');
      scene.moveBranch(good);
      const run = scene.judge();
      assertRefused(run, /not the same/, 2);
      assert.ok(run.output.includes(file), run.output);
      scene.git('project', ['checkout', '--quiet', '--', file]);
    });
  }
});
