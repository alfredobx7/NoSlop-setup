import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import test from 'node:test';
import { assertRefused, BRANCH, HELPER, LOCKED_TEST, lockedScene, Scene, TASK, TESTS } from './gatekeeper-scene.mjs';

const USAGE = /--from <sandbox>\/<branch>/;
const readLock = (scene) => readFileSync(scene.memory('locks', `${TASK}.json`), 'utf8');

test('saves the sandbox, the branch and the tests, and leaves nothing in the project', (t) => {
  const scene = new Scene(t);
  const before = scene.whatPeopleSee();
  const { status, output } = scene.lock();
  assert.equal(status, 0, output);
  const saved = readLock(scene);
  const { sandbox, branch } = JSON.parse(saved);
  assert.deepEqual({ sandbox, branch }, { sandbox: 'box', branch: BRANCH });
  for (const [path, content] of Object.entries(TESTS)) {
    assert.ok(saved.includes(`"${path}"`), path);
    assert.ok(saved.includes(createHash('sha256').update(content).digest('hex')), path);
  }
  assert.match(saved, /"100644"/);
  assert.deepEqual(scene.whatPeopleSee(), before);
});

test('saves in the common .git folder when it starts in a worktree', (t) => {
  const scene = new Scene(t);
  scene.git('project', ['worktree', 'add', '--quiet', '--detach', scene.at('other worktree')]);
  const { status, output } = scene.lock({ folder: 'other worktree' });
  assert.equal(status, 0, output);
  assert.ok(existsSync(scene.memory('locks', `${TASK}.json`)));
});

test('never overwrites a lock', (t) => {
  const scene = lockedScene(t);
  const before = readLock(scene);
  scene.build({ [LOCKED_TEST]: 'weaker\n' });
  assertRefused(scene.lock(), /already/);
  assert.equal(readLock(scene), before);
});

test('makes no lock when the tests or the branch cannot be read', (t) => {
  const scene = new Scene(t);
  scene.buildRawEntry('pointer', '120000');
  const refused = [
    { options: { tests: [LOCKED_TEST, 'tests/absent.test.mjs'] }, words: /tests\/absent\.test\.mjs/, status: 1 },
    { options: { tests: ['tests/a\u001b[2Jb'] }, words: /tests\/a/, status: 1 },
    { options: { tests: ['pointer'] }, words: /pointer/, status: 1 },
    { options: { from: 'box/absent' }, words: /absent/, status: 2 },
    { options: { from: `stranger/${BRANCH}` }, words: /stranger/, status: 2 },
  ];
  for (const { options, words, status } of refused) {
    assertRefused(scene.lock(options), words, status);
    assert.equal(existsSync(scene.memory('locks', `${TASK}.json`)), false, String(words));
  }
});

const assertNoLock = (scene, path) => {
  const run = scene.lock();
  assertRefused(run, /person.*on main first/);
  assert.ok(run.output.includes(path), run.output);
  assert.equal(existsSync(scene.memory('locks', `${TASK}.json`)), false, path);
};

test('makes no lock for tests with a guarded file that is not on main', (t) => {
  const scene = new Scene(t);
  for (const path of ['tests/deep/conftest.py', 'tests/deep/Package.JSON']) {
    scene.build({ [path]: 'new\n' });
    assertNoLock(scene, path);
  }
});

test('locks a guarded file only when it is the same on the newest main', (t) => {
  const scene = new Scene(t);
  const path = 'tests/deep/conftest.py';
  scene.commit('origin', { [path]: 'old\n' });
  scene.git('sandbox', ['fetch', '--quiet']);
  scene.build({ [path]: 'changed\n' });
  assertNoLock(scene, path);
  scene.build({ [path]: 'old\n' }, [path]);
  assertNoLock(scene, path);
  scene.build();
  scene.commit('origin', { [path]: 'newer\n' });
  assertNoLock(scene, path);
  scene.git('sandbox', ['fetch', '--quiet']);
  scene.build();
  const { status, output } = scene.lock();
  assert.equal(status, 0, output);
  assert.ok(readLock(scene).includes(`"${path}"`));
});

test('explains the command when a word in it is wrong', (t) => {
  const scene = new Scene(t);
  const wrong = [
    ...['', 'Fix', '-fix', 'a b', 'a/b', '../fix-1', 'fix-1\n'].map((task) => ({ task })),
    ...['box', 'box/', `/${BRANCH}`, `-box/${BRANCH}`, 'box/-work'].map((from) => ({ from })),
    { tests: [] },
  ];
  for (const options of wrong) {
    const { status, output } = scene.lock(options);
    assert.ok(status === 1 || status === 2, JSON.stringify(options));
    assert.match(output, USAGE, JSON.stringify(options));
  }
  assert.equal(existsSync(scene.memory('locks')), false);
});

test('stops every change to the locked tests', (t) => {
  const scene = lockedScene(t);
  const cheats = [
    { path: LOCKED_TEST, files: { [LOCKED_TEST]: 'locked \n' } },
    { path: LOCKED_TEST, files: { [LOCKED_TEST]: null } },
    { path: HELPER, files: { [HELPER]: '' } },
    { path: HELPER, files: { [HELPER]: null } },
    { path: 'tests/deep/new.mjs', files: { 'tests/deep/new.mjs': '1\n' } },
    { path: LOCKED_TEST, executable: [LOCKED_TEST] },
  ];
  for (const { path, files, executable } of cheats) {
    scene.build({ 'code.mjs': '2\n', ...files }, executable);
    const run = scene.judge();
    assertRefused(run, /locked tests/);
    assert.ok(run.output.includes(path), run.output);
  }
});

test('could not judge without a whole lock', (t) => {
  const scene = lockedScene(t);
  scene.build({ 'code.mjs': '2\n' });
  const { tests, ...withoutTests } = JSON.parse(readLock(scene));
  const broken = ['', '{}', '[null]', withoutTests, { ...withoutTests, tests: [] }, { tests }];
  for (const lock of broken) {
    const text = typeof lock === 'string' ? lock : JSON.stringify(lock);
    scene.write(`project/.git/noslop/gatekeeper/locks/${TASK}.json`, text);
    assertRefused(scene.judge(), /fix-1\.json/, 2);
  }
  rmSync(scene.memory('locks', `${TASK}.json`));
  assertRefused(scene.judge(), /lock\.mjs/, 2);
});
