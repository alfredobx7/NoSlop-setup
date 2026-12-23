import assert from 'node:assert/strict';
import test from 'node:test';
import { createGreenProject, flow } from './walk-the-flow.mjs';

const REPORT = ['done', 'report', '--text', 'The checks are in place and were tried.'];

test('is ready after every proof, and no longer when something is taken away', (t) => {
  const project = createGreenProject(t);
  assert.equal(flow(project, 'done', 'trial').status, 0);
  project.write('notes.md', 'Not committed\n');
  assert.match(flow(project, ...REPORT).output, /green no longer holds/);
  project.commit('Add notes');
  assert.equal(project.runInProject('checks/check.mjs').status, 0);
  assert.match(flow(project, ...REPORT).output, /trial no longer holds/);
  assert.match(flow(project, 'status').output, /Next: trial/);
  assert.equal(flow(project, 'done', 'trial').status, 0);
  const report = flow(project, ...REPORT);
  assert.equal(report.status, 0, report.output);
  assert.match(report.output, /The environment is ready/);
  project.removeHook('pre-push');
  const later = flow(project, 'status');
  assert.equal(later.status, 1);
  assert.doesNotMatch(later.output, /The environment is ready/);
  assert.match(later.output, /main-protected no longer holds/);
  assert.match(flow(project, 'start').output, /already has the NoSlop checks[\s\S]*Next: retell/);
});
