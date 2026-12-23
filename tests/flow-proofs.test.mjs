import assert from 'node:assert/strict';
import test from 'node:test';
import { addChecks, answerUntil, createNewProject, flow } from './walk-the-flow.mjs';

test('proves the branch, the checks and that a push to main is stopped', (t) => {
  const project = createNewProject(t);
  answerUntil(project, 'consent');
  project.git('switch', '--quiet', '--create', 'setup');
  assert.equal(flow(project, 'done', 'branch').status, 0);
  assert.equal(flow(project, 'done', 'checks').status, 1);
  addChecks(project);
  const checks = flow(project, 'done', 'checks');
  assert.equal(checks.status, 0, checks.output);
  assert.equal(flow(project, 'done', 'main-protected').status, 1);
  project.runInProject('checks/hooks/turn-on.mjs');
  project.git('add', '--all');
  const isProtected = flow(project, 'done', 'main-protected');
  assert.equal(isProtected.status, 0, isProtected.output);
  const hooks = project.read('.codex/hooks.json');
  project.write('.codex/hooks.json', 'not json run-dashboard.mjs');
  assert.equal(flow(project, 'done', 'dashboard').status, 1);
  project.write('.codex/hooks.json', hooks);
  assert.equal(flow(project, 'done', 'dashboard').status, 0);
  assert.match(flow(project, 'done', 'green').output, /no green check/);
});
