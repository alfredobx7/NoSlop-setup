import assert from 'node:assert/strict';
import test from 'node:test';
import { withAnswersOf } from '../skills/noslop-setup/scripts/flow/carry-answers.mjs';
import { answerUntil, createNewProject, flow, putChecksOnMain } from './walk-the-flow.mjs';

function choose(t, mode, sandbox, agents = 'codex') {
  const project = createNewProject(t);
  putChecksOnMain(project);
  answerUntil(project, 'choices');
  const args = ['--answer', 'Use my selection', '--hooks', 'protect-main', '--agents', agents, '--sandbox', sandbox];
  if (mode !== undefined) args.push('--agent-mode', mode);
  const result = flow(project, 'done', 'consent', ...args);
  const { records } = JSON.parse(project.read('.git/noslop/setup.json'));
  return { ...result, project, consent: records.consent };
}

for (const mode of ['gatekeeper', undefined]) {
  test(`an agent always gets the gatekeeper, with the mode ${mode}`, (t) => {
    const { status, output, consent } = choose(t, mode, 'podman');
    assert.equal(status, 0, output);
    assert.equal(consent.agentMode, 'gatekeeper');
    assert.deepEqual(consent.hooks, ['protect-main']);
    assert.deepEqual(consent.agents, ['codex']);
    assert.equal(consent.sandbox, 'podman');
  });
}

test('the checks can be set up without an agent', (t) => {
  const { status, output, consent } = choose(t, undefined, 'none', 'none');
  assert.equal(status, 0, output);
  assert.equal(Object.hasOwn(consent, 'agentMode'), false);
});

for (const { mode, sandbox, agents, reason } of [
  { mode: 'gatekeeper', sandbox: 'none', agents: 'all', reason: /isolated tests/ },
  { mode: undefined, sandbox: 'none', agents: 'all', reason: /isolated tests/ },
  { mode: 'gatekeeper', sandbox: 'docker', agents: 'none', reason: /select an agent/i },
  { mode: 'local', sandbox: 'docker', agents: 'all', reason: /only in a sandbox behind the gatekeeper/ },
  { mode: 'sandbox', sandbox: 'docker', agents: 'all', reason: /only in a sandbox behind the gatekeeper/ },
]) {
  test(`rejects ${mode} with ${sandbox} and ${agents} before saving`, (t) => {
    const { status, output, consent } = choose(t, mode, sandbox, agents);
    assert.equal(status, 1);
    assert.match(output, reason);
    assert.equal(consent, undefined);
  });
}

test('changing hooks cannot remove every sandbox agent', (t) => {
  const { project, consent } = choose(t, 'gatekeeper', 'docker');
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
  const { project } = choose(t, 'gatekeeper', 'docker');
  project.git('switch', '--create', 'setup');
  const result = flow(project, 'done', 'branch');
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /Next: agent-sandbox/);
  const proof = flow(project, 'done', 'agent-sandbox');
  assert.equal(proof.status, 1);
  assert.match(proof.output, /not verified/);
});

test('pending isolation blocks the installer even outside the setup flow', (t) => {
  const { project } = choose(t, 'gatekeeper', 'docker');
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
  const { project, consent } = choose(t, 'gatekeeper', 'docker');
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

test('an agent cannot be added later without the gatekeeper', (t) => {
  const { project, consent } = choose(t, undefined, 'none', 'none');
  const added = flow(project, 'hooks', '--on', 'review,dashboard', '--agents', 'claude', '--answer', 'Add it');
  assert.equal(added.status, 1);
  assert.match(added.output, /Run the setup again to add an agent/);
  assert.deepEqual(JSON.parse(project.read('.git/noslop/setup.json')).records.consent, consent);
});

test('a shared gatekeeper is refused at once when main on GitHub has no checks', (t) => {
  const project = createNewProject(t);
  answerUntil(project, 'choices');
  const options = ['--hooks', 'none', '--agents', 'codex', '--sandbox', 'docker', '--answer', 'Yes'];
  const { status, output } = flow(project, 'done', 'consent', ...options);
  assert.equal(status, 1);
  assert.match(output, /where --use personal --again/);
  assert.equal(JSON.parse(project.read('.git/noslop/setup.json')).records.consent, undefined);
});

for (const [agentMode, isKept] of [
  ['gatekeeper', true],
  ['sandbox', false],
  ['local', false],
  [undefined, false],
]) {
  test(`a new copy ${isKept ? 'keeps' : 'asks again for'} a choice with the mode ${agentMode}`, () => {
    const consent = { state: 'done', agents: ['codex'], hooks: [], sandbox: 'docker', agentMode };
    const { records } = withAnswersOf({ records: { consent } }, { path: 'new', draft: {}, records: {} });
    assert.equal(Object.hasOwn(records, 'consent'), isKept);
  });
}
