import assert from 'node:assert/strict';
import test from 'node:test';
import { Repository } from '../checks/git.mjs';
import { claimTurn, readBuild, saveBuild } from '../skills/noslop-setup/scripts/builds/records.mjs';
import { answerTo } from '../skills/noslop-setup/scripts/builds/tools.mjs';
import { createProject } from './temporary-project.mjs';

const DEAD = 2 ** 30;

const PULL_REQUEST = 'https://example.test/pull/1';

function scene(t, { state = 'done', problem = '' } = {}) {
  const end = { state, problem, result: problem ? undefined : PULL_REQUEST };
  const project = createProject(t);
  const repository = new Repository(project.folder);
  const started = [];
  const run = async (name) => {
    started.push(name);
    saveBuild(repository, { ...readBuild(repository, name), ...end });
  };
  const ask = async (method, params) =>
    JSON.parse(JSON.stringify(await answerTo({ method, params }, { repository, agents: ['claude', 'codex'], run })));
  const call = async (name, given) => {
    const { content, isError } = await ask('tools/call', { name, arguments: given });
    return { text: content[0].text, isError: Boolean(isError) };
  };
  return { repository, started, ask, call };
}

test('the tools are only to build and to see how it goes', async (t) => {
  const { tools } = await scene(t).ask('tools/list');
  assert.deepEqual(
    tools.map(({ name }) => name),
    ['build', 'status'],
  );
});

test('one call gives a finished pull request', async (t) => {
  const { repository, started, call } = scene(t);
  const { text, isError } = await call('build', { name: 'sum', task: 'Add a sum' });
  assert.match(text, /example\.test\/pull\/1/);
  assert.equal(isError, false);
  assert.deepEqual(started, ['sum']);
  assert.equal(readBuild(repository, 'sum').agent, 'claude');
});

test('a wrong name, an empty task or an agent without a yes starts nothing', async (t) => {
  const { started, call } = scene(t);
  for (const given of [
    { name: '../x', task: 'a' },
    { name: '-x', task: 'a' },
    { name: 'x'.repeat(61), task: 'a' },
    { name: 'x', task: ' ' },
    { name: 'x', task: 'a', agent: 'other' },
    { name: 'x', task: 7 },
    { task: 'a' },
  ]) {
    assert.equal((await call('build', given)).isError, true, JSON.stringify(given));
  }
  assert.deepEqual(started, []);
});

test('a finished task is not built again, and its name is not used for another', async (t) => {
  const { started, call } = scene(t);
  await call('build', { name: 'sum', task: 'Add a sum' });
  assert.match((await call('build', { name: 'sum', task: 'Add a sum' })).text, /pull\/1/);
  assert.equal((await call('build', { name: 'sum', task: 'Something else' })).isError, true);
  assert.equal(started.length, 1);
});

test('a task that broke goes on with the same call, but not for ever', async (t) => {
  const { started, call } = scene(t, { state: 'code', problem: 'Docker is off' });
  const given = { name: 'sum', task: 'Add a sum' };
  assert.match((await call('build', given)).text, /Docker is off/);
  for (const _ of Array(9)) await call('build', given);
  assert.equal(started.length, 5);
  assert.match((await call('build', given)).text, /user/);
});

test('only one task runs at a time, and a computer that was turned off does not block the next', async (t) => {
  const { repository, started, call } = scene(t);
  const release = claimTurn(repository, 'other');
  assert.match((await call('build', { name: 'sum', task: 'Add a sum' })).text, /other/);
  assert.deepEqual(started, []);
  release();
  claimTurn(repository, 'other', DEAD);
  await call('build', { name: 'sum', task: 'Add a sum' });
  assert.deepEqual(started, ['sum']);
});

test('the status tells where every task is', async (t) => {
  const { repository, call } = scene(t);
  assert.match((await call('status', {})).text, /no task/i);
  saveBuild(repository, { name: 'sum', state: 'judge' });
  assert.match((await call('status', {})).text, /sum.*review/is);
});

test('an unknown method is refused', async (t) => {
  await assert.rejects(scene(t).ask('files/write', {}), /files\/write/);
  assert.equal((await scene(t).call('shell', { command: 'ls' })).isError, true);
});
