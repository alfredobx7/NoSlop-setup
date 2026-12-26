import assert from 'node:assert/strict';
import test from 'node:test';
import { readLog, whatIsLeft } from './gatekeeper-checks-scene.mjs';
import {
  before,
  branchOnOrigin,
  onOrigin,
  publishScene,
  refuseEveryPush,
  setMessage,
} from './gatekeeper-publish-scene.mjs';
import { assertRefused, BRANCH } from './gatekeeper-scene.mjs';

const SECRET = 'hunter2pass';

const REFUSALS = [
  {
    name: 'origin refuses the push',
    prepare: (scene) => refuseEveryPush(scene, `no room at https://someone:${SECRET}@github.com/x`),
    words: /no room/,
  },
  {
    name: 'there is no internet for the push',
    prepare: (scene) => scene.git('project', ['config', 'remote.origin.pushurl', scene.at('not there')]),
    words: /not there|repository/,
  },
  { name: 'pr.mjs refuses the text', prepare: (scene) => setMessage(scene, 'Change the code\n'), words: /What's new/ },
  {
    name: 'a person has the branch on origin',
    prepare: (scene) => {
      const theirs = scene.git('origin', ['commit-tree', 'main^{tree}', '-p', 'main', '-m', 'Theirs']);
      scene.git('origin', ['branch', BRANCH, theirs]);
    },
    words: /delete commits|rejected|work\/fix/,
  },
];

for (const { name, prepare, words } of REFUSALS) {
  test(`pushes nothing and gives the attempt back when ${name}`, (t) => {
    const scene = publishScene(t, { attempts: 1 });
    prepare(scene);
    const then = before(scene);
    for (let run = 0; run < 2; run += 1) {
      const result = scene.judge({}, '--publish');
      assertRefused(result, words, 2);
      assert.ok(!result.output.includes(SECRET), result.output);
    }
    assert.equal(onOrigin(scene), then.origin);
    assert.deepEqual(whatIsLeft(scene), then.here);
    const line = readLog(scene).at(-1);
    assert.deepEqual([line.result, line.step], ['not judged', 'publish']);
    assert.ok(!JSON.stringify(readLog(scene)).includes(SECRET));
  });
}

test('keeps a branch that was here before when the push is refused', (t) => {
  const scene = publishScene(t);
  refuseEveryPush(scene);
  scene.git('project', ['fetch', '--quiet', 'sandbox-box', BRANCH]);
  scene.git('project', ['branch', BRANCH, scene.built]);
  const then = before(scene);
  assertRefused(scene.judge({}, '--publish'), /no room/, 2);
  assert.deepEqual(before(scene), then);
});

test('shows why when the branch is pushed and the pull request fails', (t) => {
  const scene = publishScene(t);
  scene.write('gh-fails', 'GitHub is down');
  const [, worktrees] = whatIsLeft(scene).others;
  assertRefused(scene.judge({}, '--publish'), /GitHub is down/, 2);
  assert.equal(branchOnOrigin(scene), scene.built);
  assert.equal(whatIsLeft(scene).others[1], worktrees);
});
