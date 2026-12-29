import assert from 'node:assert/strict';
import test from 'node:test';
import { draft } from './setup-draft-fixture.mjs';

test('install checks privately before configuring Gatekeeper without origin or a reviewer', (t) => {
  const { project, repo, folder, run, done, flow } = draft(t);
  const confirm = done('retell', '--text', 'Test project');
  assert.match(confirm, /flow\.mjs draft.*original project/);
  assert.doesNotMatch(confirm, /start --again/);
  for (const step of ['confirm', 'stack', 'choices']) done(step, '--answer', 'Yes');
  done(
    'consent',
    '--hooks',
    'none',
    '--agents',
    'codex',
    '--agent-mode',
    'gatekeeper',
    '--sandbox',
    'docker',
    '--answer',
    'Use Gatekeeper',
  );
  assert.match(done('branch'), /Next: checks/);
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
  assert.match(done('checks'), /Next: reviewer/);
  assert.equal(flow('done', 'reviewer', '--answer', 'Configured').status, 1);
  assert.match(done('reviewer', '--reviewer', 'review-box', '--answer', 'Use review-box'), /Next: sandbox/);
  assert.equal(repo.git('remote'), '');
  assert.equal(project.git('status', '--porcelain'), '?? .agents/');
  assert.equal(project.git('branch', '--format=%(refname:short)'), 'main');
  assert.equal(flow('done', 'placement', '--keep', 'private', '--answer', 'Keep').status, 1);
  assert.equal(run(folder, 'work.mjs', '--agent', 'codex', '--task', 'unused').status, 1);
});

test('a private draft cannot be used as approval or silently fall back to origin', (t) => {
  const { project, repo, flow } = draft(t, true);
  assert.equal(repo.git('remote'), '');
  assert.equal(project.git('remote'), 'origin');
  assert.equal(flow('done', 'placement', '--keep', 'share', '--answer', 'Publish').status, 1);
  assert.equal(project.git('branch', '--format=%(refname:short)'), 'main');
  assert.equal(flow('start', '--again').status, 1);
});
