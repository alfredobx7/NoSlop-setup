import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { createProject } from './temporary-project.mjs';
import {
  addChecks,
  answerUntil,
  createAgreedProject,
  createGreenProject,
  createNewProject,
  flow,
} from './walk-the-flow.mjs';

const OPTIONS = ['--for', 'web', '--tools', 'gitleaks', '--tests', 'node --test', '--test-file', 'node --test'];
const isThere = (project, file) => existsSync(join(project.folder, file));

test('adds nothing to a project before the user has said yes', (t) => {
  const project = createProject(t, { '.claude/skills/tool.md': 'text\n', '.agents/skills/tool.md': 'text\n' });
  project.commit('Initial commit');
  const refuses = () => {
    for (const [script, ...args] of [
      ['add-checks.mjs', ...OPTIONS],
      ['update-checks.mjs', '--keep'],
    ]) {
      assert.equal(project.runScript(script, ...args).status, 1);
      assert.equal(project.git('status', '--porcelain', '--ignored'), '');
    }
    assert.equal(isThere(project, '.git/hooks/pre-push'), false);
  };
  refuses();
  assert.match(project.runScript('add-checks.mjs', ...OPTIONS, '--list').output, /Would add/);
  refuses();
  assert.match(project.runScript('add-checks.mjs', ...OPTIONS).output, /has not said yes/);
  flow(project, 'start');
  answerUntil(project, 'choices');
  refuses();
});

test('shows every hook and its risk before the yes, and needs the names', (t) => {
  const project = createNewProject(t);
  answerUntil(project, 'choices');
  const shown = flow(project, 'status').output;
  for (const name of ['protect-main', 'check-push', 'dashboard', 'pstack', 'no-bypass']) {
    assert.match(shown, new RegExp(`${name}: .* Without it: `));
  }
  const refuses = (...args) => assert.equal(flow(project, 'done', 'consent', '--answer', 'Yes', ...args).status, 1);
  refuses();
  refuses('--hooks', 'all');
  refuses('--hooks', 'unknown', '--agents', 'codex');
  refuses('--hooks', 'dashboard', '--agents', 'none');
  assert.equal(
    flow(project, 'done', 'consent', '--answer', 'Yes', '--hooks', 'none', '--agents', 'none', '--sandbox', 'none')
      .status,
    0,
  );
});

test('adds hooks only for the agents that the user chose', (t) => {
  const files = { '.claude/skills/tool.md': 'text\n' };
  const project = createAgreedProject(t, files, { hooks: 'dashboard,check-push', agents: 'codex' });
  addChecks(project);
  assert.equal(isThere(project, '.claude/settings.json'), false);
  const hooks = project.read('.codex/hooks.json');
  assert.match(hooks, /run-dashboard/);
  assert.doesNotMatch(hooks, /claude-hook/);
  assert.doesNotMatch(project.read('AGENTS.md'), /poteto-mode|never on `main`/);
});

test('is ready without the hooks that the user said no to, and tells the risk', (t) => {
  const project = createGreenProject(t, { hooks: 'check-push', agents: 'none' });
  assert.equal(isThere(project, '.codex/hooks.json'), false);
  assert.equal(flow(project, 'done', 'trial').status, 0);
  const { status, output } = flow(project, 'done', 'report', '--text', 'The checks are in place.');
  assert.equal(status, 0, output);
  assert.match(output, /environment is ready/);
  assert.match(output, /protect-main: A mistake can go straight to the main branch/);
  project.git('switch', '--quiet', 'main');
  project.git('merge', '--quiet', 'setup');
  project.write('notes.md', 'Straight to main\n');
  project.commit('Add notes');
  assert.equal(flow(project, 'status').status, 0);
});

test('takes away and adds a hook later, when the user says so', (t) => {
  const own = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'node mine.mjs' }] }] } };
  const files = { '.claude/settings.json': `${JSON.stringify(own)}\n` };
  const project = createAgreedProject(t, files, { hooks: 'all', agents: 'claude' });
  addChecks(project);
  assert.equal(flow(project, 'hooks', '--off', 'dashboard').status, 1);
  const off = flow(project, 'hooks', '--off', 'dashboard,pstack', '--answer', 'Take those away');
  assert.equal(off.status, 0, off.output);
  assert.match(off.output, /dashboard: You have to start the dashboard yourself/);
  assert.doesNotMatch(project.read('.claude/settings.json'), /start-dashboard/);
  assert.doesNotMatch(project.read('AGENTS.md'), /poteto-mode/);
  assert.equal(JSON.parse(project.read('checks/settings.json')).hooks.includes('dashboard'), false);
  flow(project, 'hooks', '--off', 'review,tests-first,no-bypass,pull-requests,finish-green', '--answer', 'And those');
  assert.deepEqual(JSON.parse(project.read('.claude/settings.json')).hooks, own.hooks);
  assert.equal(flow(project, 'hooks', '--on', 'dashboard', '--answer', 'Put it back').status, 0);
  assert.match(project.read('.claude/settings.json'), /start-dashboard/);
  assert.match(project.read('.claude/settings.json'), /mine\.mjs/);
});

test('respects a no when the project already has the hooks', (t) => {
  const project = createAgreedProject(t, {}, { hooks: 'all', agents: 'all' });
  addChecks(project);
  project.commit('Add the checks');
  const ours = () =>
    ['.claude/settings.json', '.codex/hooks.json'].filter((file) => /checks.*hooks/.test(project.read(file)));
  assert.equal(ours().length, 2);
  const update = (hooks, agents) => {
    project.removeSetup();
    flow(project, 'start');
    flow(project, 'done', 'retell', '--text', 'A page for neighbours');
    flow(project, 'done', 'confirm', '--answer', 'Yes');
    flow(project, 'done', 'consent', '--answer', 'Yes', '--hooks', hooks, '--agents', agents, '--sandbox', 'none');
    flow(project, 'done', 'branch');
  };
  project.git('switch', '--quiet', '--create', 'update');
  update('all', 'claude');
  project.runScript('update-checks.mjs', '--keep');
  assert.deepEqual(ours(), ['.claude/settings.json']);
  update('protect-main', 'none');
  assert.equal(flow(project, 'done', 'checks').status, 1);
  project.runScript('update-checks.mjs', '--keep');
  assert.deepEqual(ours(), []);
  assert.doesNotMatch(project.read('AGENTS.md'), /poteto-mode/);
  assert.doesNotMatch(project.read('.claude/settings.json'), /attribution/);
  assert.equal(flow(project, 'done', 'checks').status, 0);
});

test('starts over from a setup of an older version', (t) => {
  const project = createAgreedProject(t);
  const setup = JSON.parse(project.read('.git/noslop/setup.json'));
  const old = { ...setup, records: { ...setup.records, consent: { state: 'done', words: 'Yes' } } };
  project.write('.git/noslop/setup.json', JSON.stringify(old));
  assert.match(flow(project, 'status').output, /older version[\s\S]*flow\.mjs start/);
  const { status, output } = flow(project, 'start');
  assert.equal(status, 0);
  assert.match(output, /Next: retell/);
});

test('takes back a hook before the checks are added', (t) => {
  const project = createAgreedProject(t);
  const off = flow(project, 'hooks', '--off', 'dashboard', '--answer', 'Not the dashboard');
  assert.equal(off.status, 0, off.output);
  assert.equal(isThere(project, 'checks'), false);
  addChecks(project);
  assert.doesNotMatch(project.read('.codex/hooks.json'), /run-dashboard/);
});

test('takes away the hooks of an agent that is no longer used', (t) => {
  const project = createAgreedProject(t, {}, { hooks: 'all', agents: 'all' });
  addChecks(project);
  flow(project, 'hooks', '--off', 'dashboard', '--agents', 'claude', '--answer', 'Only the first one');
  assert.doesNotMatch(project.read('.codex/hooks.json'), /checks/);
  assert.match(project.read('.claude/settings.json'), /claude-hook/);
});

test('takes away the last thing of ours from the settings of the agent', (t) => {
  const project = createAgreedProject(t, {}, { hooks: 'check-push,ai-names', agents: 'claude' });
  addChecks(project);
  assert.match(project.read('.claude/settings.json'), /attribution/);
  flow(project, 'hooks', '--off', 'ai-names', '--answer', 'Not that one');
  assert.doesNotMatch(project.read('.claude/settings.json'), /attribution/);
});

test('changes nothing outside our block in AGENTS.md with Windows line endings', (t) => {
  const project = createAgreedProject(t, { 'AGENTS.md': '# Mine\r\n' });
  addChecks(project);
  project.write('AGENTS.md', `${project.read('AGENTS.md').replaceAll(/\r?\n/g, '\r\n')}\r\n# Also mine\r\n`);
  const before = project.read('AGENTS.md');
  project.runScript('update-checks.mjs', '--keep');
  assert.equal(project.read('AGENTS.md'), before);
});
