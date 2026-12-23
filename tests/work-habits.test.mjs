import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { addChecks, createAgreedProject, flow } from './walk-the-flow.mjs';

const AGENT = { CLAUDE_CODE_SESSION_ID: 'test' };
const before = (tool, input) => ({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input });
const edit = (file) => before('Edit', { file_path: file });

function createWith(t, hooks) {
  const project = createAgreedProject(t, {}, { hooks, agents: 'all' });
  addChecks(project);
  project.git('switch', '--quiet', '--create', 'feature');
  project.commit('Add the checks');
  return project;
}

function commitAsAgent(project, message, ...options) {
  try {
    project.gitWith(AGENT, 'commit', '--quiet', '--message', message, ...options);
    return null;
  } catch (error) {
    return error.stderr;
  }
}

test('stops a commit from an agent until exactly that change is reviewed', (t) => {
  const project = createWith(t, 'review');
  project.runInProject('checks/hooks/turn-on.mjs');
  project.write('src/new.js', 'export const one = 1;\n');
  project.git('add', '--all');
  assert.match(commitAsAgent(project, 'Add one'), /no other agent has reviewed/);
  const brief = project.runInProject('checks/review.mjs');
  assert.equal(brief.status, 1);
  assert.match(brief.output, /git diff --cached/);
  assert.equal(project.runInProject('checks/review.mjs', '--approve', ' ').status, 2);
  assert.equal(project.runInProject('checks/review.mjs', '--approve', 'Looked at everything').status, 0);
  project.write('src/new.js', 'export const one = 2;\n');
  assert.match(commitAsAgent(project, 'Add one', '--all'), /no other agent has reviewed/);
  project.write('src/new.js', 'export const one = 1;\n');
  assert.equal(commitAsAgent(project, 'Add one', '--all'), null);
  assert.equal(commitAsAgent(project, 'Say it better', '--amend'), null);
});

test('lets the commits of the user through without a review', (t) => {
  const project = createWith(t, 'review');
  project.runInProject('checks/hooks/turn-on.mjs');
  project.write('src/new.js', 'export const one = 1;\n');
  project.commit('Add one');
  assert.equal(project.git('status', '--porcelain'), '');
});

test('does not let the agent that wrote the change approve it', (t) => {
  const project = createWith(t, 'review');
  assert.match(project.read('.claude/settings.json'), /claude-hook/);
  const approve = before('Bash', { command: 'node checks/review.mjs --approve "Fine"' });
  assert.match(project.runHook(approve), /cannot approve/);
  assert.match(
    project.runHook(before('Bash', { command: 'node checks/review.mjs --approve="Fine"' })),
    /cannot approve/,
  );
  assert.equal(project.runHook({ ...approve, agent_id: 'reviewer' }), '');
  assert.equal(project.runHook(before('Bash', { command: 'node checks/review.mjs' })), '');
});

test('stops code until a test has changed on the branch', (t) => {
  const project = createWith(t, 'tests-first');
  assert.match(project.runHook(edit('src/new.js')), /Write a test first/);
  assert.equal(project.runHook(edit('README.md')), '');
  for (const file of ['tests/new.test.mjs', 'tests/helper.mjs', 'next.config.js', 'src/types.d.mts']) {
    assert.equal(project.runHook(edit(file)), '', file);
  }
  project.write('tests/new.test.mjs', 'export {};\n');
  assert.equal(project.runHook(edit('src/new.js')), '');
  project.commit('Add the test');
  assert.equal(project.runHook(edit('src/new.js')), '');
  project.git('switch', '--quiet', '--create', 'other', 'main');
  project.git('checkout', '--quiet', 'feature~1', '--', '.');
  assert.match(project.runHook(edit('src/new.js')), /Write a test first/);
  assert.equal(project.runInProject('checks/same-behavior.mjs').status, 1);
  assert.equal(project.runInProject('checks/same-behavior.mjs', 'Only a new name').status, 0);
  assert.equal(project.runHook(edit('src/new.js')), '');
});

test('warns when the git hooks are off, and only when the user wants them', (t) => {
  const project = createWith(t, 'check-push,no-bypass');
  const start = { hook_event_name: 'SessionStart', source: 'startup' };
  assert.match(project.runHook(start), /git hooks of this project are off.*check-push/);
  project.runInProject('checks/hooks/turn-on.mjs');
  assert.equal(project.runHook(start), '');
  rmSync(join(project.folder, '.git', 'hooks', 'pre-push'));
  flow(project, 'hooks', '--off', 'check-push', '--answer', 'Not that one');
  assert.equal(project.runHook(start), '');
});

test('does not lock the agent out of a rebase or of broken settings', (t) => {
  const project = createWith(t, 'tests-first');
  project.git('checkout', '--quiet', '--detach');
  assert.equal(project.runHook(edit('src/new.js')), '');
  project.git('switch', '--quiet', 'feature');
  const badPattern = JSON.stringify({ ...JSON.parse(project.read('checks/settings.json')), testFiles: '[' });
  for (const broken of ['<<<<<<< ours\n', badPattern]) {
    project.write('checks/settings.json', broken);
    assert.equal(project.runHook(edit('checks/settings.json')), '', broken);
  }
});
