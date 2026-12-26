import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assertRefused, BRANCH, lockedScene, NO_SANDBOX, Scene } from './gatekeeper-scene.mjs';

const WOKEN = '["exec","box","true"]\n';
const GUIDE = new URL('../skills/noslop-setup/references/agent-sandbox.md', import.meta.url);

const remoteOfBox = (scene) => scene.git('project', ['config', '--default', '', '--get', 'remote.sandbox-box.url']);
const fetchedRefs = (scene) => scene.git('project', ['for-each-ref', 'refs/noslop']);

function sleepingScene(t) {
  const scene = new Scene(t);
  assert.equal(remoteOfBox(scene), '');
  scene.fallAsleep();
  return scene;
}

test('locks the tests of a sleeping sandbox whose git remote is missing', (t) => {
  const scene = sleepingScene(t);
  const { status, output } = scene.lock();
  assert.equal(status, 0, output);
  assert.equal(scene.sbxCalls(), WOKEN);
});

test('judges a sandbox that fell asleep again after the lock', (t) => {
  const scene = lockedScene(t);
  scene.letSandboxSleep();
  scene.fallAsleep();
  assert.match(scene.judge().output, NO_SANDBOX);
  assert.equal(scene.sbxCalls(), WOKEN);
});

test('wakes the sandbox again each time its branch is fetched again', (t) => {
  const scene = lockedScene(t);
  for (const content of ['first', 'second']) {
    const commit = scene.build({ 'code.mjs': `export const answer = '${content}';\n` });
    scene.fallAsleep();
    assert.match(scene.judge().output, NO_SANDBOX);
    assert.equal(scene.sbxCalls(), WOKEN);
    assert.ok(fetchedRefs(scene).includes(commit), `${BRANCH} was not fetched again`);
  }
});

test('fetches nothing when the woken sandbox still has no git remote, and gives no advice to add one', (t) => {
  const scene = new Scene(t);
  scene.git('.', ['clone', '--quiet', '--branch', BRANCH, 'sandbox', 'project/sandbox-ghost']);
  const { status, output } = scene.lock({ from: `ghost/${BRANCH}` });
  assert.notEqual(status, 0, output);
  assertRefused({ status, output }, /no git remote "sandbox-ghost"/, status);
  assert.doesNotMatch(output, /git remote add/);
  assert.equal(scene.sbxCalls(), '["exec","ghost","true"]\n');
  assert.equal(fetchedRefs(scene), '');
});

test('still advises to add the git remote origin when it is missing', (t) => {
  const scene = lockedScene(t);
  scene.git('project', ['remote', 'remove', 'origin']);
  const { status, output } = scene.judge();
  assertRefused({ status, output }, /git remote add origin/, 2);
});

test('the guide wakes the sandbox in the same command block that fetches from it', () => {
  const blocks = readFileSync(GUIDE, 'utf8')
    .split(/^```.*$/m)
    .filter((_, index) => index % 2 === 1);
  const fetching = blocks.filter((block) => block.includes('git fetch sandbox-'));
  assert.notEqual(fetching.length, 0);
  for (const block of fetching) assert.match(block, /sbx exec (\S+) true\r?\n(.*\n)*?git fetch sandbox-\1 /);
});
