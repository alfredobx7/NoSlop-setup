import assert from 'node:assert/strict';
import test from 'node:test';
import { receiptFor } from '../skills/noslop-setup/scripts/flow/agent-mode.mjs';
import { addChecks, answerUntil, createNewProject, flow } from './walk-the-flow.mjs';

const PERSONAL = '.git/noslop/settings.json';
const REVIEWER = { sandbox: 'my-reviewer', model: 'my-model', limit: 2 };
const GATEKEEPER = ['--hooks', 'none', '--agents', 'claude', '--sandbox', 'docker', '--agent-mode', 'gatekeeper'];

const personalConsent = (project, ...options) =>
  flow(project, 'done', 'consent', ...options, '--choices', 'personal', '--answer', 'Yes');

test('hooks for Codex can be shared again after they were personal', (t) => {
  const project = createNewProject(t);
  answerUntil(project, 'choices');
  const options = ['--hooks', 'review,dashboard', '--agents', 'codex', '--sandbox', 'none'];
  assert.equal(personalConsent(project, ...options).status, 0);
  project.git('switch', '--quiet', '--create', 'setup');
  assert.equal(flow(project, 'done', 'branch').status, 0);
  addChecks(project);
  const setup = JSON.parse(project.read('.git/noslop/setup.json'));
  setup.records.checks = { state: 'done' };
  setup.records['git-hooks'] = { state: 'done' };
  project.write('.git/noslop/setup.json', JSON.stringify(setup));
  assert.equal(flow(project, 'done', 'agent-hooks').status, 0);
  assert.equal(project.tryGit(['check-ignore', '.codex/hooks.json']).status, 0);
  assert.equal(flow(project, 'where', '--use', 'shared', '--again', '--answer', 'For everyone').status, 0);
  answerUntil(project, 'choices');
  assert.equal(flow(project, 'done', 'consent', ...options, '--answer', 'Yes').status, 0);
  assert.notEqual(project.tryGit(['check-ignore', '.codex/hooks.json']).status, 0);
  assert.equal(project.tryGit(['check-ignore', '.claude/settings.local.json']).status, 0);
});

for (const [name, kept] of [
  ['my-reviewer', REVIEWER],
  ['another-reviewer', { sandbox: 'another-reviewer' }],
]) {
  test(`choosing the reviewer ${name} keeps only what belongs to that reviewer`, (t) => {
    const project = createNewProject(t);
    answerUntil(project, 'choices');
    project.write(PERSONAL, JSON.stringify({ gatekeeper: { reviewer: REVIEWER } }));
    const { status, output } = personalConsent(project, ...GATEKEEPER, '--reviewer', name);
    assert.equal(status, 0, output);
    assert.deepEqual(JSON.parse(project.read(PERSONAL)).gatekeeper.reviewer, kept);
  });
}

test('a reviewer that changes during the trial is not recorded as verified', () => {
  const tried = { mode: 'gatekeeper', reviewer: REVIEWER };
  assert.equal(receiptFor(tried, { ...tried }), JSON.stringify(tried));
  assert.throws(
    () => receiptFor(tried, { ...tried, reviewer: { sandbox: 'another-reviewer' } }),
    /nothing was verified/,
  );
});
