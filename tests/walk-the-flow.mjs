import assert from 'node:assert/strict';
import { createProject } from './temporary-project.mjs';

const RETELLING = 'A page where neighbours borrow tools from each other, for one street, on the web.';

export const flow = (project, ...args) => project.runScript('flow.mjs', ...args);

export function createNewProject(t) {
  const project = createProject(t);
  project.commit('Initial commit');
  assert.equal(flow(project, 'start').status, 0);
  return project;
}

export function createExistingProject(t) {
  const project = createProject(t, { 'src/start.js': 'export const start = 1;\n' });
  project.commit('Initial commit');
  assert.equal(flow(project, 'start').status, 0);
  return project;
}

export function answerUntil(project, last, { hooks = 'all', agents = 'codex', sandbox = 'none' } = {}) {
  const answers = [
    ['retell', '--text', RETELLING],
    ['confirm', '--answer', 'Yes, that is right'],
    ['stack', '--answer', 'Yes, plain JavaScript'],
    ['choices', '--answer', 'Take all your recommendations'],
    ['consent', '--answer', 'Yes, install it', '--hooks', hooks, '--agents', agents, '--sandbox', sandbox],
  ];
  for (const [step, ...rest] of answers) {
    const { status, output } = flow(project, 'done', step, ...rest);
    assert.equal(status, 0, output);
    if (step === last) {
      return;
    }
  }
}

export function addChecks(project, ...extra) {
  const tools = [
    '--for',
    'web',
    '--tools',
    'gitleaks',
    '--tests',
    'node --test',
    '--test-file',
    'node --test',
    '--base',
    'main',
    ...extra,
  ];
  const { status, output } = project.runScript('add-checks.mjs', ...tools);
  assert.equal(status, 0, output);
}

export function createProtectedProject(t, choice, ...extra) {
  const project = createNewProject(t);
  answerUntil(project, 'consent', choice);
  project.git('switch', '--quiet', '--create', 'setup');
  flow(project, 'done', 'branch');
  addChecks(project, ...extra);
  flow(project, 'done', 'checks');
  if (choice?.sandbox === 'docker') {
    const { status, output } = flow(project, 'done', 'sandbox');
    assert.equal(status, 0, output);
  }
  project.runInProject('checks/hooks/turn-on.mjs');
  project.git('add', '--all');
  flow(project, 'done', 'git-hooks');
  flow(project, 'done', 'agent-hooks');
  assert.match(flow(project, 'status').output, /Next: green/);
  return project;
}

export function createGreenProject(t, choice, ...extra) {
  const project = createProtectedProject(t, choice, ...extra);
  const settings = JSON.parse(project.read('checks/settings.json'));
  project.write('checks/settings.json', `${JSON.stringify({ ...settings, openLog: false }, null, 2)}\n`);
  project.write(
    'tests/adds.test.mjs',
    "import assert from 'node:assert/strict';\nimport test from 'node:test';\ntest('adds', () => assert.equal(1 + 2, 3));\n",
  );
  project.commit('Add the checks');
  const check = project.runInProject('checks/check.mjs');
  assert.equal(check.status, 0, check.output);
  const green = flow(project, 'done', 'green');
  assert.equal(green.status, 0, green.output);
  return project;
}

export function createAgreedProject(t, files = {}, choice = {}) {
  const project = createNewProject(t);
  answerUntil(project, 'consent', choice);
  for (const [file, text] of Object.entries(files)) {
    project.write(file, text);
  }
  project.commit('Add the files of the project');
  return project;
}
