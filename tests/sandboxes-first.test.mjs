import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { bindToRules, proveSandboxes } from '../skills/noslop-setup/scripts/flow/sandboxes-first.mjs';
import { endLock } from '../skills/noslop-setup/scripts/early-lock/early-lock.mjs';
import { saveSetup } from '../skills/noslop-setup/scripts/flow/record.mjs';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { copyIn } from './earlier-place.mjs';
import { addChecks, RETELL, WORDS } from './early-lock-scene.mjs';
import { allWork, installRules, LIVE, localPlace } from './local-place-scene.mjs';
import { setupIn } from './setup-in.mjs';

for (const use of ['personal', 'copy', 'both']) {
  test(`with the place ${use} the sandboxes are proven before anything is installed`, async (t) => {
    const box = localPlace(t, use);
    assert.match(box.upToSandboxes(), /Next: sandboxes/);
    const early = addChecks({ folder: box.copy.folder, env: box.env });
    assert.equal(early.status, 1);
    assert.match(early.output, /sandboxes come first/);
    assert.equal(existsSync(join(box.copy.folder, 'checks')), false);
    await box.proveBoxes();
    assert.match(box.inCopy('status').output, /Next: checks/);
  });
}

test('the models are used only after a yes, and no receipt is left by a trial that failed', async (t) => {
  const box = localPlace(t, 'personal');
  box.upToSandboxes();
  const setup = setupIn(box.copy.folder);
  await assert.rejects(proveSandboxes(box.copy, setup, {}, allWork), /before using the models/);
  await assert.rejects(proveSandboxes(box.copy, setup, { live: true }, allWork), /before using the models/);
  for (const name of Object.keys(allWork)) {
    const fails = async () => {
      throw new Error(`${name} failed`);
    };
    const trial = { ...allWork, [name]: name === 'demandTestProgram' ? () => assert.fail(`${name} failed`) : fails };
    await assert.rejects(proveSandboxes(box.copy, setup, LIVE, trial), new RegExp(`${name} failed`));
  }
  const receipts = readdirSync(join(box.home, '.noslop/private-tasks')).filter((file) => file.startsWith('sandboxes-'));
  assert.deepEqual(receipts, []);
});

test('the user can name another reviewer until the sandboxes are proven', async (t) => {
  const box = localPlace(t, 'personal');
  box.upToSandboxes();
  box.done('reviewer', '--reviewer', 'other-box', ...WORDS);
  assert.equal(setupIn(box.copy.folder).records.reviewer.sandbox, 'other-box');
  await box.proveBoxes();
  assert.equal(box.inCopy('done', 'reviewer', '--reviewer', 'third-box', ...WORDS).status, 1);
});

test('the reviewer and the reserve have to be different sandboxes', (t) => {
  const box = localPlace(t, 'personal');
  box.upToSandboxes();
  const same = box.inCopy('done', 'reviewer', '--reviewer', 'one-box', '--reserve', 'one-box', ...WORDS);
  assert.equal(same.status, 1);
  assert.match(same.output, /another sandbox/);
});

test('the proven reviewers are written in the rules, and the finished rules are bound to them', async (t) => {
  const box = localPlace(t, 'personal');
  box.upToSandboxes();
  await box.proveBoxes();
  await installRules(box);
  const settings = JSON.parse(box.copy.read('HEAD', 'checks/settings.json'));
  assert.deepEqual(settings.gatekeeper.reviewer, { sandbox: 'review-box', reserve: { sandbox: 'second-box' } });
  const setup = setupIn(box.copy.folder);
  const bound = await bindToRules(box.copy, setup, async () => undefined);
  assert.equal(bound.commit, box.copy.commitOf('HEAD'));
  const { sandboxes, reviewer, consent } = setup.records;
  for (const changed of [
    { reviewer: { ...reviewer, sandbox: 'unproven-box' } },
    { consent: { ...consent, agents: ['claude', 'codex'] } },
    { sandboxes: { ...sandboxes, id: '00000000-0000-0000-0000-000000000000' } },
    { sandboxes: { ...sandboxes, id: '../../elsewhere' } },
  ]) {
    const other = { ...setup, records: { ...setup.records, ...changed } };
    await assert.rejects(
      bindToRules(box.copy, other, async () => undefined),
      /not the ones that were proven/,
    );
  }
});

test('a reviewer that was swapped in the rules is never bound', async (t) => {
  const box = localPlace(t, 'personal');
  box.upToSandboxes();
  await box.proveBoxes();
  await installRules(box);
  const setup = setupIn(box.copy.folder);
  const read = box.copy.git.bind(box.copy);
  box.copy.git = (...args) =>
    args[0] === 'show' ? read(...args).replace('"review-box"', '"swapped-box"') : read(...args);
  await assert.rejects(
    bindToRules(box.copy, setup, async () => undefined),
    /reviewers in checks\/settings\.json/,
  );
});

for (const [name, open] of [
  ['while the agent is locked', () => undefined],
  ['after the user opened the lock', ({ folder }) => endLock(new Repository(folder))],
]) {
  test(`a description that is told again ${name} keeps the place and the order`, (t) => {
    const box = localPlace(t, 'personal');
    box.done(...RETELL.slice(1));
    open(box);
    assert.match(box.flow('start').output, /is kept in/);
    assert.match(box.flow('start', '--again').output, /is kept in/);
    const drafted = box.flow('draft');
    assert.equal(drafted.status, 0, drafted.output);
    const next = copyIn(drafted.output);
    const { where, order } = setupIn(next);
    assert.deepEqual([where.use, order], ['personal', 'sandboxes-first']);
    assert.equal(existsSync(join(box.folder, '.git/noslop/setup.json')), false);
    const consent = { state: 'done', hooks: [], agents: ['claude'], sandbox: 'docker', agentMode: 'gatekeeper' };
    saveSetup(new Repository(next), { ...setupIn(next), records: { consent } });
    const early = addChecks({ folder: next, env: box.env });
    assert.equal(early.status, 1);
    assert.match(early.output, /sandboxes come first/);
  });
}

test('a reviewer is tried with the model that the project already names', async (t) => {
  const reviewer = { sandbox: 'review-box', model: 'small' };
  const box = localPlace(t, 'personal', { 'checks/settings.json': JSON.stringify({ gatekeeper: { reviewer } }) });
  box.save('consent', { hooks: [], agents: ['claude'], sandbox: 'docker', agentMode: 'gatekeeper' });
  box.save('reviewer', { sandbox: 'review-box' });
  const tried = [];
  const proveReaders = async ({ gatekeeper }) => tried.push(gatekeeper.reviewer.model);
  await proveSandboxes(box.copy, setupIn(box.copy.folder), LIVE, { ...allWork, proveReaders });
  assert.deepEqual(tried, ['small']);
});
