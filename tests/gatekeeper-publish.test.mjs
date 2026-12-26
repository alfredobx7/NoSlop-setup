import assert from 'node:assert/strict';
import test from 'node:test';
import { readLog, whatIsLeft } from './gatekeeper-checks-scene.mjs';
import {
  branchOnOrigin,
  ghCalls,
  hasApproval,
  ONLY_A_PERSON,
  onOrigin,
  PULL_REQUEST,
  publishScene,
} from './gatekeeper-publish-scene.mjs';
import { BRANCH } from './gatekeeper-scene.mjs';

const LINK = /https:\/\/github\.com\/someone\/project\/compare\/main\.\.\.work%2Ffix\?\S*title=Change/;

const WAYS = [
  { name: 'with gh', prepare: () => {}, shows: new RegExp(PULL_REQUEST) },
  { name: 'without gh', prepare: (scene) => scene.write('no-gh', ''), shows: LINK },
  {
    name: 'with the branch already here at the same commit',
    prepare: (scene) => {
      scene.git('project', ['fetch', '--quiet', 'sandbox-box', BRANCH]);
      scene.git('project', ['branch', BRANCH, scene.built]);
    },
    shows: new RegExp(PULL_REQUEST),
    keeps: true,
  },
];

for (const { name, prepare, shows, keeps } of WAYS) {
  test(`publishes exactly the judged commit ${name}`, (t) => {
    const scene = publishScene(t);
    prepare(scene);
    const main = branchOnOrigin(scene, 'main');
    const [, worktrees] = whatIsLeft(scene).others;
    const { status, output } = scene.judge({}, '--publish');
    assert.equal(status, 0, output);
    assert.match(output, shows);
    assert.match(output, ONLY_A_PERSON);
    assert.equal(branchOnOrigin(scene), scene.built);
    assert.equal(branchOnOrigin(scene, 'main'), main);
    assert.ok(hasApproval(scene));
    assert.doesNotMatch(ghCalls(scene), /merge/);
    const left = whatIsLeft(scene);
    assert.deepEqual([left.files, left.others[1]], [[], worktrees]);
    if (keeps) assert.equal(scene.git('project', ['rev-parse', BRANCH]), scene.built);
    assert.equal(readLog(scene).at(-1).result, 'approved');
  });
}

test('pushes nothing and saves no approval without --publish', (t) => {
  const scene = publishScene(t);
  const origin = onOrigin(scene);
  const { status, output } = scene.judge();
  assert.equal(status, 0, output);
  assert.equal(onOrigin(scene), origin);
  assert.ok(!hasApproval(scene));
  assert.equal(ghCalls(scene), '');
});
