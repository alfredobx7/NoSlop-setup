import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { changeSettings, checkedCommits, GOOD } from './gatekeeper-checks-scene.mjs';
import {
  branchOnOrigin,
  onOrigin,
  publishScene,
  refuseEveryPush,
  MESSAGE,
  setMessage,
} from './gatekeeper-publish-scene.mjs';
import { REVIEWER } from './gatekeeper-reviewer-scene.mjs';
import { assertRefused, BRANCH } from './gatekeeper-scene.mjs';

const OWN_FOLDER = 'git hooks';
const OWN_HOOK = `${OWN_FOLDER}/pre-push`;
const ACTIVE_HOOK = 'project/.git/hooks/pre-push';

const writesAFile = (scene) => `echo ran > "${scene.at('hook ran').replaceAll('\\', '/')}"\n`;
const foreignHook = (scene) => `#!/bin/sh\n${writesAFile(scene)}`;

function putHook(scene, path, text = foreignHook(scene)) {
  scene.write(path, text);
  chmodSync(scene.at(path), 0o755);
}

function setOwnHooks(scene) {
  changeSettings(scene, { ownHooks: OWN_FOLDER, gatekeeper: { attempts: 10, reviewer: { sandbox: REVIEWER } } });
}

function build(scene, files = {}) {
  scene.build({ ...GOOD, ...files }, Object.keys(files));
  setMessage(scene, MESSAGE);
}

function turnOnOurHooks(scene) {
  scene.git('project', ['pull', '--quiet']);
  const program = scene.at('project', 'checks', 'hooks', 'turn-on.mjs');
  const { status, stdout, stderr } = spawnSync(process.execPath, [program], {
    cwd: scene.at('project'),
    env: scene.env,
    encoding: 'utf8',
  });
  assert.equal(status, 0, stdout + stderr);
  return readFileSync(scene.at(ACTIVE_HOOK), 'utf8');
}

const FOREIGN = {
  'in .git/hooks': (scene) => putHook(scene, ACTIVE_HOOK),
  'through core.hooksPath': (scene) => {
    putHook(scene, 'their hooks/pre-push');
    scene.git('project', ['config', 'core.hooksPath', scene.at('their hooks')]);
  },
  'in the own hooks folder of the project': (scene) => {
    setOwnHooks(scene);
    build(scene);
    putHook(scene, `project/${OWN_HOOK}`);
  },
  'in the own hooks folder of the judged commit only': (scene) => {
    setOwnHooks(scene);
    build(scene, { [OWN_HOOK]: foreignHook(scene) });
  },
  'with our name and another command': (scene) =>
    putHook(scene, ACTIVE_HOOK, `#!/bin/sh\n: NoSlop\n${writesAFile(scene)}`),
  'made by us with one line added': (scene) => {
    const ours = turnOnOurHooks(scene);
    putHook(scene, ACTIVE_HOOK, ours.replace(': NoSlop\n', `: NoSlop\n${writesAFile(scene)}`));
  },
};

for (const [name, prepare] of Object.entries(FOREIGN)) {
  test(`refuses a pre-push hook ${name}, and never runs it`, (t) => {
    const scene = publishScene(t);
    prepare(scene);
    const origin = onOrigin(scene);
    assertRefused(scene.judge({}, '--publish'), /hook/, 2);
    assert.equal(checkedCommits(scene).length, 0);
    assert.equal(onOrigin(scene), origin);
    assert.ok(!existsSync(scene.at('hook ran')));
  });
}

test('publishes with the hook that turn-on writes', (t) => {
  const scene = publishScene(t);
  turnOnOurHooks(scene);
  const { status, output } = scene.judge({}, '--publish');
  assert.equal(status, 0, output);
  assert.equal(branchOnOrigin(scene), scene.built);
});

test('does not care about a foreign hook without --publish', (t) => {
  const scene = publishScene(t);
  putHook(scene, ACTIVE_HOOK);
  const { status, output } = scene.judge();
  assert.equal(status, 0, output);
  assert.ok(!existsSync(scene.at('hook ran')));
});

test('never counts an approved run that cannot be pushed as one without a judgement', (t) => {
  const scene = publishScene(t);
  refuseEveryPush(scene);
  for (let run = 0; run < 11; run += 1) {
    const result = scene.judge({}, '--publish');
    assertRefused(result, /approved but not published/, 2);
    assert.doesNotMatch(result.output, /without a judgement/);
  }
});

test('does not speak of another commit when only the name is in the way', (t) => {
  const scene = publishScene(t);
  const [shorter] = BRANCH.split('/');
  scene.git('project', ['branch', shorter, 'main']);
  const result = scene.judge({}, '--publish');
  assertRefused(result, new RegExp(`"${shorter}"`), 2);
  assert.doesNotMatch(result.output, /another commit/);
});
