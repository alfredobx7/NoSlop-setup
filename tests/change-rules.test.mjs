import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { claimTurn } from '../skills/noslop-setup/scripts/builds/turn.mjs';
import { hostRoot, problemWithMode, verifiedBinding } from '../skills/noslop-setup/scripts/flow/agent-mode.mjs';
import { finishMove, followMain, savePlan } from '../skills/noslop-setup/scripts/follow-main/follow-main.mjs';
import { handOver } from '../skills/noslop-setup/scripts/hand-over/hand-over.mjs';
import { activeBase } from '../skills/noslop-setup/templates/shared/checks/agents/activation.mjs';
import { activeCopy, newOnMain } from './active-copy-fixture.mjs';
import { approve as approveWork, CODE } from './approved-work-fixture.mjs';
import {
  RULE,
  SETTINGS,
  prepare,
  approve,
  inCopy,
  assertUnchanged,
  gitHooks,
  turnOn,
} from './change-rules-fixture.mjs';

test('after a yes and a green check the new rules are in force and the copy is ready', async (t) => {
  const box = activeCopy(t);
  await prepare(box, { files: [RULE] });
  const { message, shown } = await approve(box);
  assert.match(shown, /title = "Ours"[\s\S]*The user asked for it[\s\S]*Write yes/);
  assert.match(message, /new rules are in force/);
  assert.equal(readFileSync(inCopy(box, RULE.path), 'utf8'), RULE.text);
  assert.equal(activeBase(box.repo), box.repo.commitOf('HEAD'));
  const status = box.flow('status');
  assert.equal(status.status, 0, status.text);
  await assert.rejects(approve(box), /no proposal/);
});

test('the copy still follows main after its rules have changed', async (t) => {
  const box = activeCopy(t);
  await prepare(box, { files: [RULE] });
  await approve(box);
  newOnMain(box, 'game.txt');
  assert.equal(followMain(box.repo), activeBase(box.repo));
  assert.equal(readFileSync(inCopy(box, RULE.path), 'utf8'), RULE.text);
  assert.ok(existsSync(inCopy(box, 'game.txt')));
});

test('rules that are not green are taken back', async (t) => {
  const box = activeCopy(t);
  await prepare(box, { files: [RULE] });
  const red = () => {
    throw new Error('The check is red.');
  };
  await assert.rejects(approve(box, { check: red }), /old rules are in force again[\s\S]*red/);
  assertUnchanged(box);
  await assert.rejects(approve(box, { check: () => undefined }), /no green check/);
  assertUnchanged(box);
});

test('an interrupted change ends with the old rules', (t) => {
  const box = activeCopy(t);
  savePlan(box.read(), box.commit);
  newOnMain(box, 'other.txt');
  box.repo.git('rm', '--quiet', SETTINGS);
  assert.throws(() => activeBase(box.repo), /interrupted/);
  finishMove(box.repo);
  assertUnchanged(box);
});

test('a hook is turned off together with every file that belongs to it', async (t) => {
  const box = activeCopy(t, {}, ['protect-main', 'ai-names']);
  const { isError, text } = await prepare(box, { hooks: ['protect-main'] });
  assert.equal(isError, false, text);
  await approve(box);
  assert.deepEqual(JSON.parse(readFileSync(inCopy(box, SETTINGS), 'utf8')).hooks, ['protect-main']);
  assert.deepEqual(box.read().records.consent.hooks, ['protect-main']);
  const status = box.flow('status');
  assert.equal(status.status, 0, status.text);
});

test('the git hooks come back when the check is red or the change is interrupted', async (t) => {
  const box = activeCopy(t, {}, ['protect-main', 'ai-names']);
  const before = gitHooks(box);
  assert.ok(before.includes('pre-push'));
  await prepare(box, { hooks: [] });
  const red = () => {
    turnOn(box);
    assert.deepEqual(gitHooks(box), []);
    throw new Error('The check is red.');
  };
  await assert.rejects(approve(box, { check: red }), /old rules are in force again/);
  assert.deepEqual(gitHooks(box), before);
  for (const name of before) rmSync(join(box.repo.commonFolder, 'hooks', name));
  savePlan(box.read(), box.commit, true);
  finishMove(box.repo);
  assert.deepEqual(gitHooks(box), before);
});

test('approved code that waits is sent back when the rules change', async (t) => {
  const box = activeCopy(t);
  approveWork(box, 'sum', CODE);
  await prepare(box, { files: [RULE] });
  await approve(box);
  const { again, advice } = await handOver(box.repo, 'sum');
  assert.equal(again, 'code');
  assert.match(advice, /other rules/);
  assert.equal(box.repo.commitOf('refs/heads/sum'), null);
  approveWork(box, 'sum', CODE);
  assert.equal((await handOver(box.repo, 'sum')).state, 'done');
});

test('the proof of the agents follows the approved rules', async (t) => {
  const box = activeCopy(t);
  const { repo, read, save, folder } = box;
  const setup = read();
  const id = randomUUID();
  Object.assign(setup.records.consent, { agentMode: 'gatekeeper', sandbox: 'docker' });
  setup.records['agent-sandbox'] = { state: 'done', id };
  delete setup.records.checks;
  const receipt = (commit) => JSON.stringify(verifiedBinding(repo, setup.records.consent, commit));
  writeFileSync(join(hostRoot(), `verified-${id}.json`), receipt(box.commit));
  save(setup);
  writeFileSync(`${folder}.active.json`, JSON.stringify({ commit: box.commit, approved: read() }));
  await prepare(box, { files: [RULE] });
  await approve(box);
  const now = read();
  assert.notEqual(now.records['agent-sandbox'].id, id);
  assert.equal(problemWithMode(repo, now), null);
});

test('hidden characters are shown', async (t) => {
  const box = activeCopy(t);
  await prepare(box, { reason: 'Fine\u202e', files: [{ ...RULE, text: 'a\u200bb\n' }] });
  const { shown } = await approve(box);
  assert.match(shown, /a\\u\{200b\}b[\s\S]*Fine\\u\{202e\}/);
});

test('nothing changes while a task is running', async (t) => {
  const box = activeCopy(t);
  await prepare(box, { files: [RULE] });
  const release = await claimTurn(box.repo, 'a-task');
  t.after(release);
  await assert.rejects(approve(box), /a-task is running/);
  assertUnchanged(box);
});
