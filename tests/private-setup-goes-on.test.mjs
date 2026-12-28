import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { checkedAt, ready } from './setup-ready-fixture.mjs';

const KEEP = ['placement', '--keep', 'private', '--answer', 'Keep it private'];

function finished(t) {
  const box = ready(t);
  checkedAt(box, box.commit);
  box.done(...KEEP);
  box.done('report', '--text', 'Ready');
  return box;
}

test('a new commit after the green check opens the steps from green again, and the setup can be finished', (t) => {
  const box = ready(t);
  const { repo, folder, flow, done, read } = box;
  writeFileSync(join(folder, 'README.md'), 'A correction\n');
  repo.git('add', '--all');
  repo.git('commit', '--amend', '--no-edit');
  assert.match(flow('status').text, /Next: green/);
  assert.match(flow('done', ...KEEP).text, /next step is green/);
  checkedAt(box, repo.commitOf('HEAD'));
  assert.match(done('green'), /Next: trial/);
  assert.equal(read().records.green.commit, repo.commitOf('HEAD'));
  assert.equal(read().records.trial, undefined);
});

test('a finished private setup still holds when its status is shown', (t) => {
  const { flow } = finished(t);
  assert.equal(flow('status').status, 0);
});

for (const [name, args] of [
  ['hooks', ['hooks', '--on', 'protect-main']],
  ['sandbox', ['sandbox', '--use', 'none']],
]) {
  test(`changing the ${name} of a finished private setup is refused before anything is written`, (t) => {
    const { repo, folder, flow, read } = finished(t);
    const settings = () => readFileSync(join(folder, 'checks/settings.json'), 'utf8');
    const before = [settings(), read()];
    const result = flow(...args, '--answer', 'Change it');
    assert.equal(result.status, 1, result.text);
    assert.match(result.text, /flow\.mjs draft/);
    assert.deepEqual([settings(), read()], before);
    assert.ok(repo.isClean());
    assert.equal(flow('status').status, 0);
  });
}

test('the image can be corrected in a protected private setup before the agent has been proven', (t) => {
  const { flow, read, save } = ready(t);
  const setup = read();
  const { green: _green, trial: _trial, ...records } = setup.records;
  const consent = { ...records.consent, agentMode: 'sandbox', agents: ['codex'], sandbox: 'docker' };
  save({ ...setup, records: { ...records, consent } });
  const result = flow('sandbox', '--use', 'docker', '--image', 'node:24-slim', '--answer', 'Use Node 24');
  assert.equal(result.status, 0, result.text);
});

test('a setup in two commits says how to make it one', (t) => {
  const box = ready(t);
  box.repo.git('commit', '--allow-empty', '-m', 'Another commit');
  const commit = box.repo.commitOf('HEAD');
  const setup = box.read();
  setup.records.green.commit = commit;
  setup.records.trial.commit = commit;
  box.save(setup);
  checkedAt(box, commit);
  assert.match(box.flow('done', ...KEEP).text, /one commit[\s\S]*git reset --soft main/);
});
