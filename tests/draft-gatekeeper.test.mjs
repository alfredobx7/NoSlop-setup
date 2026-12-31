import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { draft } from './setup-draft-fixture.mjs';

test('a Gatekeeper draft verifies its own reviewer before any model use without origin', (t) => {
  const { repo, folder, done, read, save, run, flow } = draft(t);
  const setup = read();
  const consent = { state: 'done', hooks: [], agents: ['codex'], sandbox: 'docker', agentMode: 'gatekeeper' };
  setup.records = { retell: {}, confirm: {}, stack: {}, choices: {}, consent, branch: { state: 'done' } };
  save(setup);
  const result = run(
    folder,
    'add-checks.mjs',
    '--for',
    'web',
    '--tools',
    'gitleaks',
    '--tests',
    'node --test',
    '--test-file',
    'node --test',
  );
  assert.equal(result.status, 0, result.text);
  setup.records.checks = { state: 'done' };
  save(setup);
  done('reviewer', '--reviewer', 'missing-reviewer', '--reserve', 'second-reviewer', '--answer', 'Use both');
  const { gatekeeper } = JSON.parse(readFileSync(join(folder, 'checks', 'settings.json'), 'utf8'));
  assert.deepEqual(gatekeeper.reviewer, { sandbox: 'missing-reviewer', reserve: { sandbox: 'second-reviewer' } });
  const settings = JSON.parse(readFileSync(join(folder, 'checks', 'settings.json'), 'utf8'));
  settings.gatekeeper.reviewer.reserve.limit = 1;
  writeFileSync(join(folder, 'checks', 'settings.json'), JSON.stringify(settings));
  const before = read();
  delete before.records.reviewer;
  save(before);
  done('reviewer', '--reviewer', 'missing-reviewer', '--reserve', 'second-reviewer', '--answer', 'Use both');
  const again = JSON.parse(readFileSync(join(folder, 'checks', 'settings.json'), 'utf8'));
  assert.deepEqual(again.gatekeeper.reviewer.reserve, { sandbox: 'second-reviewer', limit: 1 });
  repo.git('add', '--all');
  repo.git('-c', 'user.name=Test Person', '-c', 'user.email=test@example.com', 'commit', '-m', 'Install checks');
  const commit = repo.commitOf('HEAD');
  const current = read();
  for (const name of ['sandbox', 'agent-hooks', 'green']) current.records[name] = { state: 'done', commit };
  save(current);
  const dir = join(repo.commonFolder, 'noslop', 'receipts');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${repo.treeOf(commit)}.json`), JSON.stringify({ commit }));
  const proof = flow('done', 'agent-sandbox', '--live');
  assert.equal(proof.status, 1);
  assert.match(proof.text, /Cannot verify the reviewer/);
  assert.doesNotMatch(proof.text, /origin\/main/);
  const judge = run(folder, '../templates/shared/checks/gatekeeper/judge.mjs', 'blocked', '--local');
  assert.equal(judge.status, 2, judge.text);
  assert.match(judge.text, /Private setup/);
  assert.equal(repo.git('remote'), '');
  assert.equal(read().records['agent-sandbox'], undefined);
});
