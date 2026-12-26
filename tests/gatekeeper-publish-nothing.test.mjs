import assert from 'node:assert/strict';
import test from 'node:test';
import { BROKEN, CHEAT, checkedCommits, sceneWithChecks, whatIsLeft } from './gatekeeper-checks-scene.mjs';
import {
  before,
  ghCalls,
  hasApproval,
  MESSAGE,
  publishScene,
  putOnGitHub,
  setMessage,
} from './gatekeeper-publish-scene.mjs';
import { answer, sbxRuns } from './gatekeeper-reviewer-scene.mjs';
import { assertRefused } from './gatekeeper-scene.mjs';

const rebuild = (files) => (scene) => {
  scene.build(files);
  setMessage(scene, MESSAGE);
};

const NOES = [
  { name: 'a changed locked test', prepare: rebuild(CHEAT), words: /locked tests/, code: 1 },
  { name: 'red checks', prepare: rebuild(BROKEN), words: /checks are red/, code: 1 },
  {
    name: 'a reviewer who says fix',
    prepare: (scene) => answer(scene, { say: 'Wrong.\nVERDICT {word} fix\n' }),
    words: /something to correct/,
    code: 1,
  },
  {
    name: 'a reviewer without a verdict',
    prepare: (scene) => answer(scene, { say: 'Fine.\n' }),
    words: /no judgement/,
    code: 2,
  },
];

for (const { name, prepare, words, code } of NOES) {
  test(`publishes nothing after ${name}`, (t) => {
    const scene = publishScene(t);
    prepare(scene);
    const then = before(scene);
    assertRefused(scene.judge({}, '--publish'), words, code);
    assert.deepEqual(before(scene), then);
    assert.ok(!hasApproval(scene));
    assert.equal(ghCalls(scene), '');
  });
}

test('refuses --publish without a reviewer before anything is fetched', (t) => {
  const scene = putOnGitHub(sceneWithChecks(t));
  const then = before(scene);
  assertRefused(scene.judge({}, '--publish'), /reviewer/, 2);
  assert.deepEqual(before(scene), then);
  assert.equal(scene.git('project', ['for-each-ref', 'refs/noslop/gatekeeper/fix-1/commit']), '');
  assert.equal(checkedCommits(scene).length, 0);
  assert.deepEqual(sbxRuns(scene), []);
  assert.deepEqual(whatIsLeft(scene), then.here);
});
