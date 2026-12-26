import assert from 'node:assert/strict';
import { appendFileSync, chmodSync, existsSync } from 'node:fs';
import test from 'node:test';
import { GOOD } from './gatekeeper-checks-scene.mjs';
import { branchOnOrigin, MESSAGE, onOrigin, publishScene, setMessage } from './gatekeeper-publish-scene.mjs';
import { assertRefused } from './gatekeeper-scene.mjs';

const HOOKS = ['pre-push', 'post-checkout', 'reference-transaction', 'pre-commit'];
const LOOK_THERE = '[core]\nhooksPath = githooks\n';
const PLACES = {
  'the local config': (scene) => scene.git('project', ['config', 'core.hooksPath', 'githooks']),
  'the global config': (scene) => appendFileSync(scene.at('.gitconfig'), LOOK_THERE),
  'an included config file': (scene) => {
    scene.write('project/.git/more config', LOOK_THERE);
    scene.git('project', ['config', 'include.path', 'more config']);
  },
};

const slashed = (path) => path.replaceAll('\\', '/');
const foreignHook = (scene) => `#!/bin/sh\necho ran > "${slashed(scene.at('hook ran'))}"\n`;

function assertNeverRan(scene, { status, output }) {
  assert.ok(!existsSync(scene.at('hook ran')), output);
  if (status === 0 || /is published/.test(output)) assert.equal(branchOnOrigin(scene), scene.built, output);
}

for (const [place, lookThere] of Object.entries(PLACES)) {
  for (const hook of HOOKS) {
    test(`never runs the ${hook} hook of the judged commit, named by ${place}`, (t) => {
      const scene = publishScene(t);
      const path = `githooks/${hook}`;
      scene.build({ ...GOOD, [path]: foreignHook(scene) }, [path]);
      setMessage(scene, MESSAGE);
      lookThere(scene);
      assertNeverRan(scene, scene.judge({}, '--publish'));
    });
  }
}

for (const hook of HOOKS) {
  test(`never runs a ${hook} hook that comes into .git/hooks during the review`, (t) => {
    const scene = publishScene(t);
    const path = slashed(scene.at('project', '.git', 'hooks', hook));
    appendFileSync(
      scene.at('fake reviewer.mjs'),
      `
import { chmodSync as allow, writeFileSync as put } from 'node:fs';
if (args.includes('claude') || args.includes('codex')) {
  put(${JSON.stringify(path)}, ${JSON.stringify(foreignHook(scene))});
  allow(${JSON.stringify(path)}, 0o755);
}
`,
    );
    const result = scene.judge({}, '--publish');
    assert.ok(existsSync(path), result.output);
    assertNeverRan(scene, result);
  });
}

const pushOnly = (forget) => `
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
const git = (...args) => execFileSync('git', args, { stdio: ['ignore', 'pipe', 'inherit'] }).toString().trim();
const common = git('rev-parse', '--path-format=absolute', '--git-common-dir');
for (const name of ${JSON.stringify(forget)}) rmSync(common + '/noslop/' + name, { recursive: true, force: true });
git('push', 'origin', 'HEAD:' + git('symbolic-ref', 'HEAD'));
`;

function sceneThatOnlyPushes(t, forget) {
  const scene = publishScene(t);
  scene.commit('origin', { 'checks/pr.mjs': pushOnly(forget) });
  scene.git('sandbox', ['fetch', '--quiet']);
  scene.build(GOOD);
  setMessage(scene, MESSAGE);
  return scene;
}

test('lets an approved commit through our own pre-push', (t) => {
  const scene = sceneThatOnlyPushes(t, []);
  const { status, output } = scene.judge({}, '--publish');
  assert.equal(status, 0, output);
  assert.equal(branchOnOrigin(scene), scene.built);
});

test('refuses the push in our own pre-push without a green receipt or a saved approval', (t) => {
  const scene = sceneThatOnlyPushes(t, ['receipts', 'reviews']);
  const origin = onOrigin(scene);
  assertRefused(scene.judge({}, '--publish'), /no green receipt/, 2);
  assert.equal(onOrigin(scene), origin);
});

test('sends to the pull request when the log cannot be written after the push', (t) => {
  const scene = publishScene(t);
  const log = slashed(scene.memory('log.jsonl'));
  const hook = 'origin/.git/hooks/post-receive';
  scene.write(hook, `#!/bin/sh\nrm -f "${log}"\nmkdir -p "${log}"\n`);
  chmodSync(scene.at(hook), 0o755);
  const result = scene.judge({}, '--publish');
  assertRefused(result, /log\.jsonl/, 2);
  assert.equal(branchOnOrigin(scene), scene.built);
  assert.match(result.output, /look at (its|the) pull request/i);
  assert.doesNotMatch(result.output, /nothing counts|run the command again/i);
});
