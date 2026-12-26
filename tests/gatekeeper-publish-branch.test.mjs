import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import test from 'node:test';
import { checkedCommits } from './gatekeeper-checks-scene.mjs';
import { before, hasApproval, MESSAGE, onOrigin, publishScene, setMessage } from './gatekeeper-publish-scene.mjs';
import { BRANCH, LOCKED_TEST } from './gatekeeper-scene.mjs';

function lockBranch(scene, branch) {
  scene.git('sandbox', ['checkout', '--quiet', '-B', branch]);
  setMessage(scene, MESSAGE);
  rmSync(scene.memory('locks'), { recursive: true });
  const { status, output } = scene.lock({ from: `box/${branch}`, tests: [LOCKED_TEST, 'tests/deep/'] });
  assert.equal(status, 0, output);
}

const NOT_ALLOWED = [
  { name: 'the base branch', prepare: (scene) => lockBranch(scene, 'main') },
  { name: 'a protected branch', prepare: (scene) => lockBranch(scene, 'master') },
  {
    name: 'a branch that a person has here',
    prepare: (scene) => scene.git('project', ['branch', BRANCH, 'main']),
  },
  {
    name: 'the branch that a person is working on',
    prepare: (scene) => scene.git('project', ['checkout', '--quiet', '-b', BRANCH]),
  },
];

for (const { name, prepare } of NOT_ALLOWED) {
  test(`refuses ${name} before the checks run, and moves nothing`, (t) => {
    const scene = publishScene(t);
    prepare(scene);
    const then = before(scene);
    const { status, output } = scene.judge({}, '--publish');
    assert.ok(status === 1 || status === 2, output);
    assert.match(output, /branch/i);
    assert.equal(checkedCommits(scene).length, 0);
    assert.deepEqual(before(scene), then);
    assert.ok(!hasApproval(scene));
    assert.equal(onOrigin(scene), then.origin);
  });
}
