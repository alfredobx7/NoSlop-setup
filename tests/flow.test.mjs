import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { createProject } from './temporary-project.mjs';
import { answerUntil, createExistingProject, createNewProject, flow } from './walk-the-flow.mjs';

test('stops outside a git repository', (t) => {
  const project = createProject(t);
  project.removeGit();
  const { status, output } = flow(project, 'start');
  assert.equal(status, 1);
  assert.match(output, /git init/);
});

test('chooses the path from what the project holds', (t) => {
  const empty = createProject(t, { 'README.md': '# Name\n', '.claude/skills/tool.mjs': 'run();\n' });
  assert.match(flow(empty, 'start').output, /new project/);
  const withCode = createProject(t, { 'src/start.js': 'export const start = 1;\n' });
  assert.match(flow(withCode, 'start').output, /already has code/);
  const withOtherCode = createProject(t, { 'main.tf': 'terraform {}\n' });
  assert.match(flow(withOtherCode, 'start').output, /already has code/);
  const withChecks = createProject(t, { 'checks/settings.json': '{}\n' });
  assert.match(flow(withChecks, 'start').output, /already has the NoSlop checks/);
});

test('refuses a step that is not next', (t) => {
  const project = createNewProject(t);
  const { status, output } = flow(project, 'done', 'consent', '--answer', 'Yes');
  assert.equal(status, 1);
  assert.match(output, /The next step is retell/);
});

test('needs the words of the user for a yes', (t) => {
  const project = createNewProject(t);
  answerUntil(project, 'retell');
  for (const args of [[], ['--text', 'The user agreed'], ['--answer', '  ']]) {
    const { status, output } = flow(project, 'done', 'confirm', ...args);
    assert.equal(status, 1);
    assert.match(output, /--answer/);
  }
});

test('retells the project on every path', (t) => {
  assert.match(flow(createNewProject(t), 'status').output, /Next: retell/);
  assert.match(flow(createExistingProject(t), 'status').output, /Next: retell/);
});

test('runs the tests of an existing project before anything is suggested', (t) => {
  const project = createExistingProject(t);
  answerUntil(project, 'confirm');
  const early = flow(project, 'done', 'choices', '--answer', 'Yes');
  assert.match(early.output, /The next step is tests-today/);
  const red = flow(project, 'done', 'tests-today', '--command', 'node -e "process.exit(3)"');
  assert.equal(red.status, 1);
  assert.match(red.output, /exit code 3/);
  const green = flow(project, 'done', 'tests-today', '--command', 'node -e "process.exit(0)"');
  assert.equal(green.status, 0, green.output);
});

test('never accepts words for a step that has to be proven', (t) => {
  const project = createNewProject(t);
  answerUntil(project, 'consent');
  const { status, output } = flow(project, 'done', 'branch', '--answer', 'Yes, it is done');
  assert.equal(status, 1);
  assert.match(output, /main/);
});

test('says ready only when every step holds', (t) => {
  const project = createNewProject(t);
  assert.equal(flow(project, 'status').status, 1);
  assert.doesNotMatch(flow(project, 'status').output, /environment is ready/);
});

test('lets the user decline only what is optional', (t) => {
  const project = createNewProject(t);
  const { status, output } = flow(project, 'decline', 'retell', '--answer', 'Skip it');
  assert.equal(status, 1);
  assert.match(output, /cannot be skipped/);
});

test('ends an existing project that wants nothing new, without any files', (t) => {
  const project = createExistingProject(t);
  answerUntil(project, 'confirm');
  assert.equal(flow(project, 'done', 'tests-today', '--command', 'node -e "process.exit(0)"').status, 0);
  const declined = flow(project, 'decline', 'choices', '--answer', 'No, it is fine as it is');
  assert.equal(declined.status, 0, declined.output);
  const reported = flow(project, 'done', 'report', '--text', 'Nothing was added. The project keeps its own tools.');
  assert.match(reported.output, /Nothing from NoSlop was added/);
  assert.match(reported.output, /environment is ready/);
  assert.match(reported.output, /No, it is fine as it is/);
  assert.equal(project.git('status', '--porcelain'), '');
});

test('keeps what is recorded outside the files of the project', (t) => {
  const project = createNewProject(t);
  answerUntil(project, 'retell');
  assert.equal(project.git('status', '--porcelain'), '');
  const saved = readFileSync(join(project.folder, '.git/noslop/setup.json'), 'utf8');
  assert.match(saved, /neighbours borrow tools/);
});
