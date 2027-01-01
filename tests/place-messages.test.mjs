import assert from 'node:assert/strict';
import test from 'node:test';
import { answerUntil, createNewProject, flow } from './walk-the-flow.mjs';

const OPTIONS = ['--hooks', 'review', '--agents', 'none', '--sandbox', 'none', '--answer', 'Yes'];

for (const [name, line, isTold] of [
  ['is told when git sees the shared hook file again', '/.codex/hooks.json\n', true],
  ['is not told when nothing was hidden', '', false],
]) {
  test(`the user ${name}`, (t) => {
    const project = createNewProject(t);
    answerUntil(project, 'choices');
    project.write('.git/info/exclude', line);
    const { status, output } = flow(project, 'done', 'consent', ...OPTIONS);
    assert.equal(status, 0, output);
    assert.equal(/Git sees \.codex\/hooks\.json again/.test(output), isTold);
  });
}

test('a refused agent without a sandbox leaves the hidden files hidden', (t) => {
  const project = createNewProject(t);
  answerUntil(project, 'choices');
  project.write('.git/info/exclude', '/.codex/hooks.json\n');
  const { status, output } = flow(project, 'done', 'consent', ...OPTIONS, '--agents', 'codex');
  assert.notEqual(status, 0, output);
  assert.equal(project.read('.git/info/exclude'), '/.codex/hooks.json\n');
});
