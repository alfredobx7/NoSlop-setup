import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import {
  BROKEN,
  CHEAT,
  dockerCalls,
  GOOD,
  GREEN,
  sceneWithChecks,
  sceneWithSettings,
  turnDockerOff,
  whatIsLeft,
} from './gatekeeper-checks-scene.mjs';
import { assertRefused } from './gatekeeper-scene.mjs';

const MOST_RUNS_WITHOUT_JUDGEMENT = 10;
const PYTHON_FILES = ['pyproject.toml', 'requirements.txt', 'requirements-dev.txt', 'packages/app/requirements.txt'];
const FAULTS = `import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { basename, dirname, join } from 'node:path';
const { rmSync, writeFileSync } = fs;
const { rm } = fs.promises;
const failRemoval = (path) => {
  const isWorkFolder = basename(dirname(String(path))) === 'temporary files' && fs.existsSync(join(String(path), 'project'));
  if (process.env.FAULT === 'removal' && isWorkFolder) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
};
fs.promises.rm = async (path, options) => (failRemoval(path), rm(path, options));
fs.rmSync = (path, options) => (failRemoval(path), rmSync(path, options));
fs.writeFileSync = (path, data, options) => {
  const isClaim = String(path).includes(join('gatekeeper', 'attempts'));
  if (process.env.FAULT !== 'claim' || !isClaim) return writeFileSync(path, data, options);
  writeFileSync(path, '', options);
  throw Object.assign(new Error('no space left'), { code: 'ENOSPC' });
};
syncBuiltinESMExports();
`;

function addFaults(scene) {
  scene.write('faults.mjs', FAULTS);
  scene.env.NODE_OPTIONS = `${scene.env.NODE_OPTIONS ?? ''} --import=${pathToFileURL(scene.at('faults.mjs')).href}`;
  return scene;
}

test('refuses a task after 10 runs that reached the checks without a judgement', (t) => {
  const scene = sceneWithChecks(t, { gatekeeper: { attempts: 1 } });
  const good = scene.build(GOOD);
  scene.git('sandbox', ['update-ref', '-d', 'refs/heads/work/fix']);
  for (let run = 0; run <= MOST_RUNS_WITHOUT_JUDGEMENT; run += 1) assertRefused(scene.judge(), /could not fetch/, 2);
  scene.moveBranch(good);
  turnDockerOff(scene);
  for (let run = 1; run <= MOST_RUNS_WITHOUT_JUDGEMENT; run += 1)
    assertRefused(scene.judge(), /docker is not running/, 2);
  const callsBefore = dockerCalls(scene);
  const { status, output } = scene.judge();
  assert.ok(status === 1 || status === 2, output);
  assert.match(output, /\b10 runs\b[^.]*without a judgement/i);
  assert.match(output, /\buser\b/i);
  assert.doesNotMatch(output, /no attempt is left/i);
  assert.equal(dockerCalls(scene), callsBefore);
});

test('counts no green run without a reviewer, neither as an attempt nor among the 10 runs', (t) => {
  const scene = sceneWithChecks(t, { gatekeeper: { attempts: 1 } });
  scene.build(GOOD);
  for (let run = 0; run <= MOST_RUNS_WITHOUT_JUDGEMENT; run += 1) assertRefused(scene.judge(), GREEN, 2);
});

test('uses no installed packages when a Python package file is not the one of main', async (t) => {
  const scene = sceneWithChecks(t);
  const onMain = Object.fromEntries(PYTHON_FILES.map((file) => [file, 'as on main\n']));
  scene.commit('origin', { ...onMain, '.gitignore': 'ignored/\nnode_modules\n' });
  scene.git('sandbox', ['fetch', '--quiet']);
  scene.git('project', ['pull', '--quiet', '--ff-only', 'origin', 'main']);
  scene.write('project/node_modules/needed/index.js', 'module.exports = 1;');
  const good = scene.build(GOOD);
  assertRefused(scene.judge(), GREEN, 2);
  for (const file of PYTHON_FILES) {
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

test('keeps a red result and removes the worktree when the folder cannot be removed', (t) => {
  const scene = addFaults(sceneWithChecks(t));
  scene.build(BROKEN);
  const before = whatIsLeft(scene);
  assertRefused(scene.judge({ env: { FAULT: 'removal' } }), /the test broke/);
  assert.deepEqual(whatIsLeft(scene), before);
});

test('removes a claim file that could not be written', (t) => {
  const scene = addFaults(sceneWithSettings(t, { gatekeeper: { attempts: 1 } }));
  scene.build(CHEAT);
  assertRefused(scene.judge({ env: { FAULT: 'claim' } }), /no space left/, 2);
  assertRefused(scene.judge(), /locked tests/);
});
