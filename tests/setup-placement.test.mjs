import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { draft } from './setup-draft-fixture.mjs';

function ready(t, existingReviewer = false) {
  const box = draft(t, true);
  const { repo, save, read, folder, run } = box;
  repo.git('config', 'user.name', 'Test Person');
  repo.git('config', 'user.email', 'test@example.com');
  const setup = read();
  const consent = { state: 'done', hooks: [], agents: [], sandbox: 'none', agentMode: 'local' };
  setup.records = { consent, branch: { state: 'done' } };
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
  if (existingReviewer) {
    const file = join(folder, 'checks', 'settings.json');
    const config = JSON.parse(readFileSync(file, 'utf8'));
    config.gatekeeper = { reviewer: { sandbox: 'old-reviewer' } };
    writeFileSync(file, JSON.stringify(config));
  }
  repo.git('add', '--all');
  repo.git('commit', '-m', 'Install checks');
  const commit = repo.commitOf('HEAD');
  for (const name of ['retell', 'confirm', 'stack', 'choices', 'checks', 'green', 'trial'])
    setup.records[name] = { state: 'done', commit };
  save(setup);
  const receipt = join(repo.commonFolder, 'noslop', 'receipts', `${repo.treeOf(commit)}.json`);
  return { ...box, receipt, commit };
}

for (const keep of ['private', 'share', 'local-main']) {
  test(`placement ${keep} keeps main and origin under user control`, (t) => {
    const { project, flow, read, receipt, commit, done } = ready(t);
    const before = project.git('rev-parse', 'main');
    const args = ['placement', '--keep', keep, '--answer', 'My choice'];
    assert.equal(flow('done', ...args).status, 1);
    assert.equal(read().records.placement, undefined);
    mkdirSync(dirname(receipt), { recursive: true });
    writeFileSync(receipt, JSON.stringify({ commit }));
    assert.equal(flow('done', 'placement', '--keep', 'unknown', '--answer', 'Test').status, 1);
    assert.match(done(...args), /Next: report/);
    assert.equal(project.git('rev-parse', 'main'), before);
    assert.equal(project.git('remote'), 'origin');
    if (keep === 'private') assert.equal(project.git('branch', '--format=%(refname:short)'), 'main');
    else assert.equal(project.git('rev-parse', 'setup/noslop'), commit);
    if (keep === 'local-main') {
      assert.equal(flow('done', 'report', '--text', 'Still waiting').status, 1);
      project.git('merge', '--ff-only', 'setup/noslop');
    }
    assert.match(done('report', '--text', 'Ready'), /environment is ready/);
    assert.equal(flow('status').status, 0);
    const saved = read();
    saved.records.placement.keep = keep === 'share' ? 'private' : 'share';
    const file = join(dirname(dirname(receipt)), 'setup.json');
    writeFileSync(file, JSON.stringify(saved));
    assert.equal(flow('status').status, 1);
  });
}

test('a different private commit cannot inherit green checks or authorize a branch export', (t) => {
  const { repo, project, flow, receipt, commit } = ready(t);
  mkdirSync(dirname(receipt), { recursive: true });
  writeFileSync(receipt, JSON.stringify({ commit }));
  repo.git('commit', '--allow-empty', '-m', 'Another commit');
  assert.equal(flow('done', 'placement', '--keep', 'share', '--answer', 'Share').status, 1);
  assert.equal(project.git('branch', '--format=%(refname:short)'), 'main');
});

test('a private local setup refuses Gatekeeper operations even when a reviewer was present', (t) => {
  const { folder, run, receipt, commit, done } = ready(t, true);
  mkdirSync(dirname(receipt), { recursive: true });
  writeFileSync(receipt, JSON.stringify({ commit }));
  done('placement', '--keep', 'private', '--answer', 'Private');
  done('report', '--text', 'Private setup');
  const judge = run(folder, '../templates/shared/checks/gatekeeper/judge.mjs', 'blocked', '--local');
  assert.match(judge.text, /Gatekeeper was not activated/);
  assert.equal(judge.status, 2);
});

test('the setup never replaces an existing branch when preparing to share', (t) => {
  const { project, flow, receipt, commit } = ready(t);
  mkdirSync(dirname(receipt), { recursive: true });
  writeFileSync(receipt, JSON.stringify({ commit }));
  project.git('branch', 'setup/noslop');
  assert.equal(flow('done', 'placement', '--keep', 'share', '--answer', 'Share').status, 1);
  assert.equal(project.git('rev-parse', 'main'), project.git('rev-parse', 'setup/noslop'));
});
