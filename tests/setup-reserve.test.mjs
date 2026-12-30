import assert from 'node:assert/strict';
import test from 'node:test';
import { checkReviewers, proveReaders } from '../skills/noslop-setup/scripts/flow/protected.mjs';
import { answerUntil, createNewProject, flow } from './walk-the-flow.mjs';

const PERSONAL = '.git/noslop/settings.json';
const GATEKEEPER = ['--hooks', 'none', '--agents', 'claude', '--sandbox', 'docker', '--agent-mode', 'gatekeeper'];
const BOTH = { gatekeeper: { reviewer: { sandbox: 'first', reserve: { sandbox: 'second', model: 'reserve-model' } } } };

const consent = (project, ...options) => flow(project, 'done', 'consent', ...GATEKEEPER, ...options, '--answer', 'Yes');
const personal = ['--choices', 'personal', '--reviewer', 'first'];

for (const { name, before, options, after } of [
  { name: 'is saved', before: {}, options: ['--reserve', 'second'], after: { sandbox: 'second' } },
  {
    name: 'keeps its own settings',
    before: { sandbox: 'second', limit: 1 },
    options: ['--reserve', 'second'],
    after: { sandbox: 'second', limit: 1 },
  },
  {
    name: 'gets no settings of another one',
    before: { sandbox: 'third', limit: 1 },
    options: ['--reserve', 'second'],
    after: { sandbox: 'second' },
  },
  { name: 'is gone when the user leaves it out', before: { sandbox: 'second' }, options: [], after: undefined },
]) {
  test(`the reserve that the user names ${name}`, (t) => {
    const project = createNewProject(t);
    answerUntil(project, 'choices');
    const reviewer = { sandbox: 'first', ...(before.sandbox && { reserve: before }) };
    project.write(PERSONAL, JSON.stringify({ gatekeeper: { reviewer } }));
    const { status, output } = consent(project, ...personal, ...options);
    assert.equal(status, 0, output);
    assert.deepEqual(JSON.parse(project.read(PERSONAL)).gatekeeper.reviewer.reserve, after);
  });
}

test('a reserve without a reviewer, or in the project, is not left out in silence', (t) => {
  const project = createNewProject(t);
  answerUntil(project, 'choices');
  for (const options of [
    ['--reserve', 'second'],
    ['--choices', 'project', '--reserve', 'second'],
  ]) {
    const { status, output } = consent(project, ...options);
    assert.equal(status, 1);
    assert.match(output, /--reserve/);
  }
  const same = consent(project, ...personal, '--reserve', 'first');
  assert.equal(same.status, 1);
  assert.match(same.output, /another sandbox/);
});

test('the setup proves that both reviewers are closed', async () => {
  const find = async (name) => ({ name, agent: 'claude', folder: '/work' });
  const seen = [];
  const allClosed = async ({ name }) => {
    seen.push(name);
    return 0;
  };
  await checkReviewers(BOTH, find, allClosed);
  assert.deepEqual(seen, ['first', 'second']);
  await assert.rejects(
    checkReviewers(BOTH, find, async ({ name }) => (name === 'second' ? 1 : 0)),
    /isolation/,
  );
});

test('the setup sees that both reviewers answer', async () => {
  const find = async (name) => ({ name, agent: 'codex', folder: '/work' });
  const seen = [];
  const run = async ({ name }, { task, model }) => {
    seen.push([name, model]);
    return { exitCode: 0, stdout: task.split(' ').at(-1) };
  };
  await proveReaders(BOTH, run, find);
  assert.deepEqual(seen, [
    ['first', undefined],
    ['second', 'reserve-model'],
  ]);
  const silent = async (sandbox, work) =>
    sandbox.name === 'second' ? { exitCode: 1, stdout: '' } : run(sandbox, work);
  await assert.rejects(proveReaders(BOTH, silent, find), /did not answer/);
});
