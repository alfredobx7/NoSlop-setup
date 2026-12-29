import assert from 'node:assert/strict';
import test from 'node:test';
import { addChecks, answerUntil, createNewProject, flow } from './walk-the-flow.mjs';

const PERSONAL = '.git/noslop/settings.json';
const CODEX = '.codex/hooks.json';
const OWN = { program: 'docker', image: 'my-own-image:1', install: 'my own install' };

function pushable(project) {
  project.runInProject('checks/hooks/turn-on.mjs');
  project.git('init', '--quiet', '--bare', '.git/remote.git');
  project.git('remote', 'add', 'origin', '.git/remote.git');
  project.commit('Add the checks');
  assert.equal(project.tryGit(['push', 'origin', 'setup']).status, 0);
}

function personalProject(t, { hooks = 'protect-main', agents = 'none', sandbox = 'none', before = null } = {}) {
  const project = createNewProject(t);
  answerUntil(project, 'choices');
  if (before) project.write(PERSONAL, JSON.stringify(before));
  const chosen = ['--hooks', hooks, '--agents', agents, '--sandbox', sandbox];
  const result = flow(project, 'done', 'consent', ...chosen, '--choices', 'personal', '--answer', 'Yes');
  assert.equal(result.status, 0, result.output);
  project.git('switch', '--quiet', '--create', 'setup');
  assert.equal(flow(project, 'done', 'branch').status, 0);
  addChecks(project);
  return project;
}

test('hooks that the project shares are pushed by someone with a reviewer of their own', (t) => {
  const project = createNewProject(t);
  answerUntil(project, 'consent', { hooks: 'protect-main' });
  project.git('switch', '--quiet', '--create', 'setup');
  assert.equal(flow(project, 'done', 'branch').status, 0);
  addChecks(project);
  pushable(project);
  project.write(PERSONAL, JSON.stringify({ gatekeeper: { reviewer: { sandbox: 'my-reviewer' } } }));
  project.write(CODEX, '{}\n');
  project.commit('Change the shared hooks');
  const { status, output } = project.tryGit(['push', 'origin', 'setup']);
  assert.equal(status, 0, output);
});

test('a personal file that comes in with a merge is stopped too', (t) => {
  const project = personalProject(t);
  pushable(project);
  project.git('switch', '--quiet', '--create', 'other');
  project.commit('Work on another branch');
  project.git('switch', '--quiet', 'setup');
  project.git('merge', '--quiet', '--no-ff', '--no-commit', 'other');
  project.write(CODEX, '{}\n');
  project.git('add', '--force', CODEX);
  project.git('commit', '--quiet', '--message', 'Merge the other branch');
  const { status, output } = project.tryGit(['push', 'origin', 'setup']);
  assert.notEqual(status, 0);
  assert.match(output, /only for this computer/);
});

test('an own image and install command for the sandbox are kept', (t) => {
  const project = personalProject(t, { sandbox: 'docker', before: { sandbox: OWN } });
  assert.deepEqual(JSON.parse(project.read(PERSONAL)).sandbox, OWN);
});

test('nothing changes when a hook file turns out to be shared', (t) => {
  const project = personalProject(t, { hooks: 'review,dashboard', agents: 'codex' });
  const setup = JSON.parse(project.read('.git/noslop/setup.json'));
  setup.records['agent-hooks'] = { state: 'done' };
  project.write('.git/noslop/setup.json', JSON.stringify(setup));
  project.write(CODEX, '{}\n');
  project.git('add', '--force', CODEX);
  const before = project.read(PERSONAL);
  const { status, output } = flow(project, 'hooks', '--off', 'dashboard', '--answer', 'Not that one');
  assert.equal(status, 1);
  assert.match(output, /Nothing was changed/);
  assert.equal(project.read(PERSONAL), before);
});
