import assert from 'node:assert/strict';
import test from 'node:test';
import { answerUntil, createNewProject, flow } from './walk-the-flow.mjs';

function choose(t, mode) {
  const project = createNewProject(t);
  answerUntil(project, 'choices');
  const options = ['--agents', 'codex', '--hooks', 'none', '--agent-mode', mode, '--sandbox', 'docker'];
  const result = flow(project, 'done', 'consent', ...options, '--answer', 'Use the protected launcher');
  assert.equal(result.status, 0, result.output);
  project.git('switch', '--create', 'setup');
  assert.equal(flow(project, 'done', 'branch').status, 0);
  return project;
}

test('the setup offers separate choices for coding and running tests', (t) => {
  const project = createNewProject(t);
  answerUntil(project, 'choices');
  const text = flow(project, 'status').output;
  assert.match(text, /--agent-mode/);
  assert.match(text, /local, sandbox or gatekeeper/);
  assert.match(text, /--sandbox/);
});

test('protected setup requires a deliberate live trial and never accepts a text assertion', (t) => {
  const project = choose(t, 'sandbox');
  const result = flow(project, 'done', 'agent-sandbox', '--answer', 'Passed');
  assert.equal(result.status, 1);
  assert.match(result.output, /--live/);
  assert.match(flow(project, 'status').output, /Next: agent-sandbox/);
});

test('Gatekeeper cannot activate without an independent reviewer configured on the trusted base', (t) => {
  const project = choose(t, 'gatekeeper');
  const result = flow(project, 'done', 'agent-sandbox', '--live');
  assert.equal(result.status, 1);
  assert.match(result.output, /reviewer/);
  assert.doesNotMatch(result.output, /environment is ready/);
});

test('the local choice requires no agent sandbox', (t) => {
  const project = choose(t, 'local');
  const result = flow(project, 'status');
  assert.doesNotMatch(result.output, /agent-sandbox/);
  assert.match(result.output, /Next: checks/);
});

test('the launcher refuses an unverified setup before reading the work request', (t) => {
  const project = choose(t, 'sandbox');
  const result = project.runScript('work.mjs', '--agent', 'codex', '--task', 'missing.txt');
  assert.equal(result.status, 1);
  assert.match(result.output, /not verified/);
  assert.doesNotMatch(result.output, /missing.txt/);
});

test('the launcher refuses a local setup instead of running code on the host', (t) => {
  const project = choose(t, 'local');
  const result = project.runScript('work.mjs', '--agent', 'codex', '--task', 'missing.txt');
  assert.equal(result.status, 1);
  assert.match(result.output, /protected launcher/);
});

test('rejects a project-only claim that isolation passed', (t) => {
  const project = choose(t, 'sandbox');
  const path = '.git/noslop/setup.json';
  const setup = JSON.parse(project.read(path));
  setup.records['agent-sandbox'] = { state: 'done', id: '00000000-0000-0000-0000-000000000000' };
  project.write(path, JSON.stringify(setup));
  const result = project.runScript('work.mjs', '--agent', 'codex', '--task', 'missing.txt');
  assert.match(result.output, /not verified/);
  assert.equal(result.status, 1);
});

test('a Gatekeeper setup refuses a reviewer that cannot be verified on this host', (t) => {
  const project = createNewProject(t);
  answerUntil(project, 'choices');
  project.write(
    'checks/settings.json',
    JSON.stringify({
      gatekeeper: { reviewer: { sandbox: 'missing-reviewer' } },
      sandbox: { program: 'docker' },
    }),
  );
  project.commit('Name a reviewer');
  project.git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  const result = flow(
    project,
    'done',
    'consent',
    '--agents',
    'codex',
    '--hooks',
    'none',
    '--agent-mode',
    'gatekeeper',
    '--sandbox',
    'docker',
    '--answer',
    'Select Gatekeeper',
  );
  assert.equal(result.status, 0, result.output);
  project.git('switch', '--create', 'setup');
  assert.equal(flow(project, 'done', 'branch').status, 0);
  const proof = flow(project, 'done', 'agent-sandbox', '--live');
  assert.equal(proof.status, 1);
  assert.match(proof.output, /Cannot verify the reviewer/);
  assert.match(flow(project, 'status').output, /Next: agent-sandbox/);
});

test('resuming a task retries an interrupted install before handing over the task', async () => {
  const { launchRegistered } = await import('../skills/noslop-setup/scripts/flow/protected.mjs');
  const repository = {
    tryGit: () => JSON.stringify({ sandbox: { image: 'node:22-slim', install: 'pnpm install --frozen-lockfile' } }),
  };
  const attempts = [];
  const api = {
    runTask: async (host, task, work, install) => {
      assert.equal(host.base, 'current');
      assert.equal(task.name, 'registered');
      attempts.push(install);
      if (attempts.length === 1) throw new Error('Install failed');
      return work.task;
    },
  };
  const launch = () =>
    launchRegistered(api, repository, { base: 'current' }, { name: 'registered' }, { task: 'Continue' });
  await assert.rejects(launch, /Install failed/);
  assert.equal(await launch(), 'Continue');
  assert.equal(attempts.length, 2);
  for (const command of attempts) {
    assert.ok(command.includes('node:22-slim'));
    assert.ok(command.includes('pnpm install --frozen-lockfile'));
  }
});
