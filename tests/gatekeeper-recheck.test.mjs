import assert from 'node:assert/strict';
import test from 'node:test';
import { BROKEN, checkedCommits, GOOD, sceneWithChecks, whatIsLeft } from './gatekeeper-checks-scene.mjs';
import { BRANCH, TASK } from './gatekeeper-scene.mjs';

const approvalOf = (scene) => ({
  task: TASK,
  result: 'approved',
  commit: scene.git('sandbox', ['rev-parse', 'HEAD']),
});

const push = (scene) => scene.git('sandbox', ['push', '--quiet', 'origin', `HEAD:refs/heads/${BRANCH}`]);

function publishedScene(t, files = GOOD) {
  const scene = sceneWithChecks(t);
  scene.build(files);
  push(scene);
  scene.write('project/.git/noslop/gatekeeper/log.jsonl', `${JSON.stringify(approvalOf(scene))}\n`);
  return scene;
}

const recheck = (scene) => scene.start('recheck.mjs', [TASK]);

test('a pull request is checked again on top of what was merged', (t) => {
  const scene = publishedScene(t);
  const merged = scene.commit('origin', { 'other.mjs': 'export const other = 1;\n' });
  const { status, output } = recheck(scene);
  assert.equal(status, 0, output);
  assert.match(output, /^READY/);
  const [checked] = checkedCommits(scene);
  const parents = scene.git('project', ['rev-parse', `${checked.commit}^@`]);
  assert.equal(parents, merged);
  const files = scene.git('project', ['ls-tree', '--name-only', checked.commit]);
  assert.match(files, /other\.mjs/);
  assert.match(scene.git('project', ['show', `${checked.commit}:code.mjs`]), /answer = 2/);
  assert.deepEqual(whatIsLeft(scene).files, []);
  assert.equal(scene.git('origin', ['rev-parse', BRANCH]), scene.git('sandbox', ['rev-parse', 'HEAD']));
});

test('nothing runs when main has not moved', (t) => {
  const scene = publishedScene(t);
  const { status, output } = recheck(scene);
  assert.equal(status, 0, output);
  assert.match(output, /^READY/);
  assert.deepEqual(checkedCommits(scene), []);
});

test('a pull request that no longer works is not ready', (t) => {
  const scene = publishedScene(t, BROKEN);
  scene.commit('origin', { 'other.mjs': 'export const other = 1;\n' });
  const { status, output } = recheck(scene);
  assert.equal(status, 1, output);
  assert.match(output, /checks are red/);
});

test('a pull request that collides with main is not ready, and nothing runs', (t) => {
  const scene = publishedScene(t);
  scene.commit('origin', { 'code.mjs': 'export const answer = 3;\n' });
  const { status, output } = recheck(scene);
  assert.equal(status, 1, output);
  assert.match(output, /same lines/);
  assert.deepEqual(checkedCommits(scene), []);
});

for (const how of ['--no-ff', '--squash']) {
  test(`a pull request that was merged with ${how} is merged`, (t) => {
    const scene = publishedScene(t);
    scene.commit('origin', { 'other.mjs': 'export const other = 1;\n' });
    scene.git('origin', ['merge', '--quiet', how, BRANCH]);
    if (how === '--squash') scene.git('origin', ['commit', '--quiet', '--message', 'Merge it']);
    const { status, output } = recheck(scene);
    assert.equal(status, 0, output);
    assert.match(output, /^MERGED/);
    assert.deepEqual(checkedCommits(scene), []);
  });
}

test('checks that the branch has changed never run on this computer', (t) => {
  const scene = publishedScene(t, { ...GOOD, 'checks/check.mjs': "console.log('GREEN  Everything');\n" });
  scene.commit('origin', { 'other.mjs': 'export const other = 1;\n' });
  const { status, output } = recheck(scene);
  assert.equal(status, 2, output);
  assert.match(output, /checks\/check\.mjs/);
  assert.deepEqual(checkedCommits(scene), []);
});

test('a branch that someone changed after the approval is not ready, and its code never runs', (t) => {
  const scene = publishedScene(t);
  scene.commit('sandbox', { 'code.mjs': 'export const answer = 4;\n' });
  push(scene);
  const { status, output } = recheck(scene);
  assert.equal(status, 1, output);
  assert.match(output, /Nobody has judged it/);
  assert.deepEqual(checkedCommits(scene), []);
});

test('a file that main has with other letters is not ready, and nothing runs', (t) => {
  const scene = publishedScene(t, { ...GOOD, 'Other.mjs': 'export const other = 2;\n' });
  scene.commit('origin', { 'other.mjs': 'export const other = 1;\n' });
  const { status, output } = recheck(scene);
  assert.equal(status, 1, output);
  assert.match(output, /same file on Windows/);
  assert.deepEqual(checkedCommits(scene), []);
});

test('a branch that is gone was merged or closed', (t) => {
  const scene = publishedScene(t);
  scene.git('origin', ['branch', '--quiet', '-D', BRANCH]);
  const { status, output } = recheck(scene);
  assert.equal(status, 0, output);
  assert.match(output, /^CLOSED/);
});
