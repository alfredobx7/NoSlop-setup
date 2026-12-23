import assert from 'node:assert/strict';
import test from 'node:test';
import { createProject } from './temporary-project.mjs';
import {
  addChecks,
  answerUntil,
  createAgreedProject,
  createExistingProject,
  createNewProject,
  flow,
} from './walk-the-flow.mjs';

test('refuses the main branch of the project, whatever its name is', (t) => {
  const project = createProject(t);
  project.commit('Initial commit');
  project.git('branch', '--move', 'trunk');
  flow(project, 'start');
  answerUntil(project, 'consent');
  const onTrunk = flow(project, 'done', 'branch');
  assert.equal(onTrunk.status, 1);
  assert.match(onTrunk.output, /trunk/);
  project.git('switch', '--quiet', '--create', 'setup');
  assert.equal(flow(project, 'done', 'branch').status, 0);
  addChecks(project);
  flow(project, 'done', 'checks');
  project.runInProject('checks/hooks/turn-on.mjs');
  const { status, output } = flow(project, 'done', 'git-hooks');
  assert.equal(status, 1);
  assert.match(output, /trunk/);
});

test('says what is wrong with a damaged record, and keeps it', (t) => {
  const project = createNewProject(t);
  for (const text of ['{}', '[]', '{ broken', '{ "path": "other", "records": {} }']) {
    project.write('.git/noslop/setup.json', text);
    for (const command of ['status', 'start']) {
      const { status, output } = flow(project, command);
      assert.equal(status, 1);
      assert.match(output, /setup\.json is damaged/);
    }
    assert.equal(project.read('.git/noslop/setup.json'), text);
  }
  assert.equal(flow(project, 'start', '--again').status, 0);
});

test('keeps the path when an unfinished setup starts over', (t) => {
  const project = createNewProject(t);
  project.write('checks/settings.json', '{}\n');
  assert.match(flow(project, 'start', '--again').output, /This is a new project/);
});

test('accepts green tests that print a lot', (t) => {
  const project = createExistingProject(t);
  answerUntil(project, 'confirm');
  const command = 'node -e "process.stdout.write(\'x\'.repeat(3000000))"';
  const { status, output } = flow(project, 'done', 'tests-today', '--command', command);
  assert.equal(status, 0, output.slice(0, 500));
});

test('lets the user go on with red tests only after they have run', (t) => {
  const project = createExistingProject(t);
  answerUntil(project, 'confirm');
  const early = flow(project, 'decline', 'tests-today', '--answer', 'Go on anyway');
  assert.equal(early.status, 1);
  assert.match(early.output, /Run the tests first/);
  flow(project, 'done', 'tests-today', '--command', 'node -e "process.exit(1)"');
  assert.equal(flow(project, 'decline', 'tests-today', '--answer', 'Go on anyway').status, 0);
  flow(project, 'start', '--again');
  answerUntil(project, 'confirm');
  assert.equal(flow(project, 'decline', 'tests-today', '--answer', 'Go on anyway').status, 1);
});

test('sees that an update has not been made', (t) => {
  const project = createAgreedProject(t, { 'README.md': '# Name\n' });
  addChecks(project);
  project.write('checks/results.mjs', 'export const old = true;\n');
  project.commit('Add the checks');
  project.removeSetup();
  assert.match(flow(project, 'start').output, /already has the NoSlop checks/);
  flow(project, 'done', 'retell', '--text', 'A page for neighbours');
  flow(project, 'done', 'confirm', '--answer', 'Yes');
  flow(project, 'done', 'consent', '--answer', 'Yes', '--hooks', 'all', '--agents', 'codex', '--sandbox', 'none');
  project.git('switch', '--quiet', '--create', 'update');
  flow(project, 'done', 'branch');
  const { status, output } = flow(project, 'done', 'checks');
  assert.equal(status, 1);
  assert.match(output, /checks\/results\.mjs/);
  assert.match(output, /update-checks\.mjs/);
  project.runScript('update-checks.mjs', '--replace');
  assert.equal(flow(project, 'done', 'checks').status, 0);
});

test('asks for the main branch instead of guessing a feature branch', (t) => {
  const project = createProject(t);
  project.commit('Initial commit');
  project.git('branch', '--move', 'trunk');
  project.git('switch', '--quiet', '--create', 'feature');
  const unsure = flow(project, 'start');
  assert.equal(unsure.status, 1);
  assert.match(unsure.output, /start --main/);
  assert.equal(flow(project, 'start', '--main', 'missing').status, 1);
  assert.equal(flow(project, 'start', '--main', 'trunk').status, 0);
  answerUntil(project, 'consent');
  assert.equal(flow(project, 'done', 'branch').status, 0);
});

test('reads the main branch from the settings of an older setup', (t) => {
  const project = createProject(t, { 'checks/settings.json': '{ "base": "trunk" }\n' });
  project.commit('Initial commit');
  project.git('branch', '--move', 'trunk');
  project.git('switch', '--quiet', '--create', 'feature');
  assert.equal(flow(project, 'start').status, 0);
  assert.equal(JSON.parse(project.read('.git/noslop/setup.json')).mainBranch, 'trunk');
});

test('corrects the main branch of a setup that has started', (t) => {
  const project = createNewProject(t);
  project.git('branch', 'trunk');
  const mainBranch = () => JSON.parse(project.read('.git/noslop/setup.json')).mainBranch;
  const ignored = flow(project, 'start', '--main', 'trunk');
  assert.equal(ignored.status, 1);
  assert.match(ignored.output, /start --again --main/);
  assert.equal(flow(project, 'start', '--again', '--main', 'missing').status, 1);
  assert.equal(flow(project, 'start', '--again', '--main', 'trunk').status, 0);
  assert.equal(mainBranch(), 'trunk');
  assert.equal(flow(project, 'start', '--again').status, 0);
  assert.equal(mainBranch(), 'trunk');
});

test('asks for the main branch when the server has more branches than the computer', (t) => {
  const project = createProject(t);
  project.commit('Initial commit');
  project.git('branch', '--move', 'feature');
  project.git('update-ref', 'refs/remotes/origin/feature', 'HEAD');
  project.git('update-ref', 'refs/remotes/origin/develop', 'HEAD');
  const { status, output } = flow(project, 'start');
  assert.equal(status, 1);
  assert.match(output, /start --main/);
  assert.equal(flow(project, 'start', '--main', 'develop').status, 0);
});
