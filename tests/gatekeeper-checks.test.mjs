import assert from 'node:assert/strict';
import { chmodSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, relative } from 'node:path';
import test from 'node:test';
import {
  BROKEN,
  checkedCommits,
  dockerCalls,
  GOOD,
  GREEN,
  sceneWithChecks,
  settingsWith,
  turnDockerOff,
  whatIsLeft,
} from './gatekeeper-checks-scene.mjs';
import { assertRefused, NO_SANDBOX } from './gatekeeper-scene.mjs';

const isOutside = (folder, path) => {
  const way = relative(folder, path);
  return way.startsWith('..') || isAbsolute(way);
};

const OUTCOMES = [
  { name: 'green', files: GOOD, status: 2, words: GREEN },
  { name: 'red', files: BROKEN, status: 1, words: /red line 60\.[\s\S]*the test broke/ },
  { name: 'docker that is off', files: GOOD, prepare: turnDockerOff, status: 2, words: /docker is not running/ },
];

for (const { name, files, prepare, status, words } of OUTCOMES) {
  test(`runs the checks of main on the exact commit and removes the worktree: ${name}`, (t) => {
    const scene = sceneWithChecks(t);
    const commit = scene.build(files);
    prepare?.(scene);
    const marker = scene.at('hook-ran');
    scene.write('project/.git/hooks/post-checkout', `#!/bin/sh\necho ran >> '${marker.replaceAll('\\', '/')}'\n`);
    chmodSync(scene.at('project', '.git', 'hooks', 'post-checkout'), 0o755);
    const before = whatIsLeft(scene);
    const run = scene.judge();
    assertRefused(run, words, status);
    if (words !== GREEN) assert.doesNotMatch(run.output, GREEN);
    assert.doesNotMatch(run.output, /hunter2/);
    const checked = checkedCommits(scene);
    assert.equal(checked.length, 1);
    assert.deepEqual([checked[0].commit, checked[0].changed], [commit, '']);
    assert.ok(isOutside(scene.at('project'), checked[0].folder), checked[0].folder);
    assert.equal(existsSync(checked[0].folder), false);
    assert.deepEqual(readdirSync(scene.at('temporary files')), []);
    assert.deepEqual(whatIsLeft(scene), before);
    assert.equal(existsSync(marker), false);
  });
}

test('checks the code of the commit, not of the project folder, and compares it with the newest main', (t) => {
  const scene = sceneWithChecks(t);
  scene.build(GOOD);
  scene.write('project/code.mjs', BROKEN['code.mjs']);
  assertRefused(scene.judge(), GREEN, 2);
  const sent = readdirSync(scene.at('sent')).map((name) => readFileSync(scene.at('sent', name), 'utf8'));
  assert.ok(sent.length > 0);
  const newestMain = scene.git('origin', ['rev-parse', '--short=7', 'main']);
  const report = readFileSync(scene.at('project', '.checks', 'latest.log'), 'utf8');
  assert.ok(report.includes(`compared with origin/main (${newestMain})`), report);
  for (const code of sent) assert.ok(code.includes(GOOD['code.mjs']) && !code.includes(BROKEN['code.mjs']));
});

test('never puts the commit on disk when the settings on main have no sandbox', (t) => {
  const scene = sceneWithChecks(t, { sandbox: undefined });
  const marker = scene.at('on-disk');
  scene.write('project/.git/info/attributes', 'code.mjs filter=spy\n');
  const spy = `echo seen >> '${marker.replaceAll('\\', '/')}'; cat`;
  scene.git('project', ['config', 'filter.spy.smudge', spy]);
  scene.write('project/checks/settings.json', settingsWith());
  scene.build(GOOD);
  const run = scene.judge();
  assert.equal(run.status, 2, run.output);
  assert.match(run.output, NO_SANDBOX);
  assert.equal(existsSync(marker), false);
  assert.equal(dockerCalls(scene), '');
  assert.deepEqual(checkedCommits(scene), []);
  scene.git('project', [
    'checkout-index',
    '--force',
    `--prefix=${scene.at('proof').replaceAll('\\', '/')}/`,
    'code.mjs',
  ]);
  assert.equal(existsSync(marker), true);
});

test('a commit cannot take the sandbox away or bring one', (t) => {
  for (const { onMain, inCommit, words } of [
    { onMain: {}, inCommit: { sandbox: undefined }, words: GREEN },
    { onMain: { sandbox: undefined }, inCommit: {}, words: NO_SANDBOX },
  ]) {
    const scene = sceneWithChecks(t, onMain);
    scene.build({ ...GOOD, 'checks/settings.json': settingsWith(inCommit) });
    assertRefused(scene.judge(), /checks\/settings\.json.*person/);
    assert.equal(dockerCalls(scene), '');
    assert.deepEqual(checkedCommits(scene), []);
    scene.build(GOOD);
    assert.match(scene.judge().output, words);
  }
});
