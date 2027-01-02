import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ghCalls, hasApproval, onOrigin, publishScene } from './gatekeeper-publish-scene.mjs';
import { BRANCH, TASK } from './gatekeeper-scene.mjs';

const local = (scene) => scene.git('project', ['for-each-ref', '--format=%(objectname)', `refs/heads/${BRANCH}`]);

test('hands off the reviewed commit locally without pushing or switching branches', (t) => {
  const scene = publishScene(t);
  const remote = onOrigin(scene);
  const before = scene.git('project', ['rev-parse', 'HEAD']);
  const { status, output } = scene.judge({}, '--local');
  assert.equal(status, 0, output);
  assert.match(output, /local branch/i);
  assert.equal(local(scene), scene.built);
  assert.ok(hasApproval(scene));
  const record = scene.at('project', '.git', 'noslop', 'gatekeeper', 'handoff', `${TASK}.json`);
  assert.equal(JSON.parse(readFileSync(record, 'utf8')).commit, scene.built);
  assert.equal(onOrigin(scene), remote);
  assert.equal(scene.git('project', ['rev-parse', 'HEAD']), before);
  assert.equal(ghCalls(scene), '');
});

test('rejects a conflicting handoff choice before any work', (t) => {
  const scene = publishScene(t);
  const result = scene.judge({}, '--local', '--publish');
  assert.equal(result.status, 2);
  assert.match(result.output, /choose either/i);
  assert.equal(local(scene), '');
  assert.equal(ghCalls(scene), '');
});

test('never overwrites a local branch even after approval', (t) => {
  const scene = publishScene(t);
  scene.git('project', ['branch', BRANCH, 'HEAD']);
  const before = local(scene);
  const result = scene.judge({}, '--local');
  assert.notEqual(result.status, 0);
  assert.match(result.output, /another commit/);
  assert.equal(local(scene), before);
  assert.ok(!hasApproval(scene));
});

test('no local branch exists after a reviewer refuses', (t) => {
  const scene = publishScene(t, { say: 'Needs changes.\nVERDICT {word} fix\n' });
  const result = scene.judge({}, '--local');
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /reviewer found something/);
  assert.equal(local(scene), '');
  assert.ok(!hasApproval(scene));
});

for (const option of ['--local', '--publish']) {
  test(`a changed candidate during review stops ${option}`, (t) => {
    const scene = publishScene(t);
    const remote = onOrigin(scene);
    const reviewer = readFileSync(scene.at('fake reviewer.mjs'), 'utf8');
    const move = `execFileSync('git', ['-C', join(root, 'sandbox'), 'update-ref', 'refs/heads/${BRANCH}', 'origin/main']);`;
    scene.write('fake reviewer.mjs', reviewer.replace('const word =', `${move}\n  const word =`));
    const result = scene.judge({}, option);
    assert.notEqual(result.status, 0, result.output);
    assert.match(result.output, /changed during review/);
    assert.equal(local(scene), '');
    assert.equal(onOrigin(scene), remote);
    assert.ok(!hasApproval(scene));
    assert.equal(ghCalls(scene), '');
  });
}

test('a change to main during review cancels a local handoff', (t) => {
  const scene = publishScene(t);
  const reviewer = readFileSync(scene.at('fake reviewer.mjs'), 'utf8');
  const advance = `execFileSync('git', ['-C', join(root, 'origin'), 'commit', '--allow-empty', '-m', 'Advance main']);`;
  scene.write('fake reviewer.mjs', reviewer.replace('const word =', `${advance}\n  const word =`));
  const result = scene.judge({}, '--local');
  assert.equal(result.status, 2, result.output);
  assert.match(result.output, /changed during review/);
  assert.equal(local(scene), '');
  assert.ok(!hasApproval(scene));
});
