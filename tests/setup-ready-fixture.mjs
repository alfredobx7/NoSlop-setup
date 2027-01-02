import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { draft } from './setup-draft-fixture.mjs';

export function ready(t, existingReviewer = false, files = {}, hooks = []) {
  const box = draft(t, true, files);
  const { repo, save, read, folder, run } = box;
  repo.git('config', 'user.name', 'Test Person');
  repo.git('config', 'user.email', 'test@example.com');
  const setup = read();
  const consent = { state: 'done', hooks, agents: [], sandbox: 'none', agentMode: 'local' };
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
  if (hooks.length > 0) {
    const file = join(folder, 'checks', 'settings.json');
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), hooks }));
    setup.records['git-hooks'] = { state: 'done' };
  }
  if (existingReviewer) {
    const file = join(folder, 'checks', 'settings.json');
    const config = JSON.parse(readFileSync(file, 'utf8'));
    config.gatekeeper = { reviewer: { sandbox: 'old-reviewer' } };
    writeFileSync(file, JSON.stringify(config));
  }
  repo.git('add', '--all');
  repo.git('commit', '-m', 'Install checks');
  const commit = repo.commitOf('HEAD');
  if (hooks.length > 0)
    execFileSync(process.execPath, [join(folder, 'checks', 'hooks', 'turn-on.mjs')], { cwd: folder });
  for (const name of ['retell', 'confirm', 'stack', 'choices', 'checks', 'green', 'trial'])
    setup.records[name] = { state: 'done', commit };
  save(setup);
  const receipt = join(repo.commonFolder, 'noslop', 'receipts', `${repo.treeOf(commit)}.json`);
  return { ...box, receipt, commit };
}

export function checkedAt({ repo }, commit) {
  const receipt = join(repo.commonFolder, 'noslop', 'receipts', `${repo.treeOf(commit)}.json`);
  mkdirSync(dirname(receipt), { recursive: true });
  writeFileSync(receipt, JSON.stringify({ commit }));
}
