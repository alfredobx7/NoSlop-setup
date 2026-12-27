import assert from 'node:assert/strict';
import test from 'node:test';
import { answerUntil, createNewProject, flow } from './walk-the-flow.mjs';

function choose(t, mode, sandbox, agents = 'codex') {
  const project = createNewProject(t);
  answerUntil(project, 'choices');
  const args = ['--answer', 'Use my selection', '--hooks', 'protect-main', '--agents', agents, '--sandbox', sandbox];
  if (mode !== undefined) args.push('--agent-mode', mode);
  const result = flow(project, 'done', 'consent', ...args);
  const { records } = JSON.parse(project.read('.git/noslop/setup.json'));
  return { ...result, project, consent: records.consent };
}

for (const mode of ['local', 'sandbox', 'gatekeeper']) {
  test(`records ${mode} separately from hooks and test isolation`, (t) => {
    const sandbox = mode === 'gatekeeper' ? 'podman' : 'none';
    const { status, output, consent } = choose(t, mode, sandbox);
    assert.equal(status, 0, output);
    assert.equal(consent.agentMode, mode);
    assert.deepEqual(consent.hooks, ['protect-main']);
    assert.deepEqual(consent.agents, ['codex']);
    assert.equal(consent.sandbox, sandbox);
  });
}

test('older commands leave the execution mode unspecified', (t) => {
  const { status, output, consent } = choose(t, undefined, 'docker');
  assert.equal(status, 0, output);
  assert.equal(Object.hasOwn(consent, 'agentMode'), false);
});

for (const { mode, sandbox, agents, reason } of [
  { mode: 'gatekeeper', sandbox: 'none', agents: 'all', reason: /isolated tests/ },
  { mode: 'sandbox', sandbox: 'docker', agents: 'none', reason: /select an agent/i },
  { mode: 'unknown', sandbox: 'docker', agents: 'all', reason: /local, sandbox or gatekeeper/ },
]) {
  test(`rejects ${mode} with ${sandbox} and ${agents} before saving`, (t) => {
    const { status, output, consent } = choose(t, mode, sandbox, agents);
    assert.equal(status, 1);
    assert.match(output, reason);
    assert.equal(consent, undefined);
  });
}

test('changing hooks cannot remove every sandbox agent', (t) => {
  const { project, consent } = choose(t, 'sandbox', 'none');
  const changed = flow(project, 'hooks', '--off', 'protect-main', '--agents', 'none', '--answer', 'Remove agents');
  assert.equal(changed.status, 1);
  assert.match(changed.output, /select an agent/i);
  assert.deepEqual(JSON.parse(project.read('.git/noslop/setup.json')).records.consent, consent);
});

test('changing test isolation cannot turn off the gatekeeper prerequisite', (t) => {
  const { project, consent } = choose(t, 'gatekeeper', 'docker');
  project.write('checks/settings.json', '{}');
  const changed = flow(project, 'sandbox', '--use', 'none', '--answer', 'Run on host');
  assert.equal(changed.status, 1);
  assert.match(changed.output, /isolated tests/);
  assert.equal(project.read('checks/settings.json'), '{}');
  assert.deepEqual(JSON.parse(project.read('.git/noslop/setup.json')).records.consent, consent);
});

test('the setup cannot report a requested sandbox as verified by consent alone', (t) => {
  const { project } = choose(t, 'sandbox', 'none');
  project.git('switch', '--create', 'setup');
  const result = flow(project, 'done', 'branch');
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /Next: agent-sandbox/);
  const proof = flow(project, 'done', 'agent-sandbox');
  assert.equal(proof.status, 1);
  assert.match(proof.output, /not verified/);
});

test('pending isolation blocks the installer even outside the setup flow', (t) => {
  const { project } = choose(t, 'sandbox', 'none');
  const result = project.runScript(
    'add-checks.mjs',
    '--for',
    'web',
    '--tests',
    'node --test',
    '--test-file',
    'node --test',
  );
  assert.equal(result.status, 1);
  assert.match(result.output, /not verified/);
  assert.equal(project.git('status', '--porcelain'), '');
});

for (const [command, ...args] of [
  ['update-checks.mjs', '--keep'],
  ['flow.mjs', 'hooks', '--on', 'check-commit', '--answer', 'Add checks'],
  ['flow.mjs', 'sandbox', '--use', 'docker', '--answer', 'Use Docker'],
]) {
  test(`pending isolation blocks ${command} ${args[0]} writes`, (t) => {
    const { project, consent } = choose(t, 'gatekeeper', 'docker');
    project.write(
      'checks/settings.json',
      JSON.stringify({
        hooks: ['protect-main'],
        tools: ['gitleaks'],
        tests: { all: 'node --test', file: ['node', '--test'] },
      }),
    );
    project.commit('Existing checks');
    const result = project.runScript(command, ...args);
    assert.equal(result.status, 1);
    assert.match(result.output, /not verified/);
    assert.equal(project.git('status', '--porcelain'), '');
    assert.deepEqual(JSON.parse(project.read('.git/noslop/setup.json')).records.consent, consent);
  });
}

test('an isolation request on a hook change cannot be silently ignored', (t) => {
  const { project, consent } = choose(t, 'local', 'none');
  const result = flow(
    project,
    'hooks',
    '--on',
    'check-commit',
    '--agent-mode',
    'sandbox',
    '--answer',
    'Enable with isolation',
  );
  assert.equal(result.status, 1);
  assert.match(result.output, /done consent/);
  assert.deepEqual(JSON.parse(project.read('.git/noslop/setup.json')).records.consent, consent);
});
