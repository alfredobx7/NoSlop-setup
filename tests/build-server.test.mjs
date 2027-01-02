import assert from 'node:assert/strict';
import test from 'node:test';
import { Repository } from '../checks/git.mjs';
import { readBuild, saveBuild } from '../skills/noslop-setup/scripts/builds/records.mjs';
import { answerTo } from '../skills/noslop-setup/scripts/builds/tools.mjs';
import { claimTurn } from '../skills/noslop-setup/scripts/builds/turn.mjs';
import { createProject } from './temporary-project.mjs';

const SETTINGS = { base: 'origin/main', tools: ['biome'], tests: { all: 'node --test', file: ['node', '--test'] } };
const PULL_REQUEST = 'https://example.test/pull/1';
const APPROVAL = 'Yes, build it';

function scene(t, { state = 'done', problem = '', note = '' } = {}) {
  const end = { state, problem, note, result: problem ? undefined : PULL_REQUEST };
  const project = createProject(t);
  project.write('checks/settings.json', JSON.stringify(SETTINGS));
  const repository = new Repository(project.folder);
  const started = [];
  const run = async (name) => {
    started.push(name);
    saveBuild(repository, { ...readBuild(repository, name), ...end });
  };
  const ask = async (method, params) =>
    JSON.parse(
      JSON.stringify(await answerTo({ method, params }, { repository, agents: ['claude', 'codex'], run, start: run })),
    );
  const callAsIs = async (name, given) => {
    const { content, isError } = await ask('tools/call', { name, arguments: given });
    return { text: content[0].text, isError: Boolean(isError) };
  };
  const call = (name, given) => callAsIs(name, { approval: APPROVAL, ...given });
  return { repository, started, ask, call, callAsIs };
}

test('the tools are only to build and to see how it goes', async (t) => {
  const { tools } = await scene(t).ask('tools/list');
  assert.deepEqual(
    tools.map(({ name }) => name),
    ['build', 'queue', 'cancel', 'terminal', 'rules', 'hand_in', 'packages', 'status'],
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

test('only one task runs at a time', async (t) => {
  const { repository, started, call } = scene(t);
  const release = await claimTurn(repository, 'other');
  t.after(release);
  const { text, isError } = await call('build', { name: 'sum', task: 'Add a sum' });
  assert.match(text, /other is running now, so sum waits/);
  assert.equal(isError, false);
  assert.deepEqual(started, []);
  await release();
  await call('build', { name: 'sum' });
  assert.deepEqual(started, ['sum']);
});

test('two calls at the same moment never run two tasks at once', async (t) => {
  const project = createProject(t);
  project.write('checks/settings.json', JSON.stringify(SETTINGS));
  const repository = new Repository(project.folder);
  const started = [];
  const run = async (name) => {
    const release = await claimTurn(repository, name);
    if (!release) return;
    started.push(name);
    saveBuild(repository, { ...readBuild(repository, name), state: 'done', result: PULL_REQUEST });
    await release();
  };
  const call = (name) =>
    answerTo(
      { method: 'tools/call', params: { name: 'build', arguments: { name, task: 'Add a sum', approval: APPROVAL } } },
      { repository, agents: ['claude'], run, start: run },
    );
  const answers = JSON.parse(JSON.stringify(await Promise.all([call('one'), call('two')])));
  assert.equal(started.length, 1);
  assert.equal(answers.filter(({ content }) => /waits for its turn/.test(content[0].text)).length, 1);
});

test('a task that finished while the call waited is not started again', async (t) => {
  const { repository, started, call } = scene(t);
  const task = { name: 'sum', task: 'Add a sum', agent: 'claude', starts: 1 };
  saveBuild(repository, { ...task, state: 'judge' });
  const answer = call('build', { name: 'sum', task: 'Add a sum' });
  saveBuild(repository, { ...task, state: 'done', result: PULL_REQUEST });
  assert.match((await answer).text, /pull\/1/);
  assert.deepEqual(started, []);
  assert.equal(readBuild(repository, 'sum').state, 'done');
});

test('a new chat goes on with only the name of the task', async (t) => {
  const { repository, started, call } = scene(t);
  saveBuild(repository, { name: 'sum', task: 'Add a sum', agent: 'claude', state: 'code', starts: 1 });
  assert.match((await call('build', { name: 'sum' })).text, /pull\/1/);
  assert.deepEqual(started, ['sum']);
  assert.match((await call('build', { name: 'new' })).text, /Say what to build/);
});

test('the main branch is refused before any agent is paid', async (t) => {
  const { started, call } = scene(t);
  assert.match((await call('build', { name: 'main', task: 'Add a sum' })).text, /protected/);
  assert.deepEqual(started, []);
});

test('another agent for a task that has one is refused, and an old problem or note is not shown while it runs', async (t) => {
  const { repository, call } = scene(t, { state: 'code', problem: 'Docker is off', note: 'It is still on' });
  const given = { name: 'sum', task: 'Add a sum' };
  await call('build', given);
  assert.match((await call('build', { ...given, agent: 'codex' })).text, /claude already/);
  const seen = [];
  const run = async () => {
    const { problem, note } = readBuild(repository, 'sum');
    seen.push(problem, note);
  };
  await answerTo(
    { method: 'tools/call', params: { name: 'build', arguments: given } },
    { repository, agents: ['claude'], run, start: run },
  );
  assert.deepEqual(seen, [undefined, undefined]);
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

test('a new task starts only with the words that the user approved it with', async (t) => {
  const { repository, started, callAsIs } = scene(t);
  for (const approval of [undefined, '', '  ', 7, 'x'.repeat(2001)]) {
    const { text, isError } = await callAsIs('build', { name: 'sum', task: 'Add a sum', approval });
    assert.equal(isError, true);
    assert.match(text, /retell/i);
  }
  assert.deepEqual(started, []);
  assert.equal(readBuild(repository, 'sum'), null);
  await callAsIs('build', { name: 'sum', task: 'Add a sum', approval: APPROVAL });
  assert.equal(readBuild(repository, 'sum').approval, APPROVAL);
});

test('a task that is already approved goes on without a new approval', async (t) => {
  const { started, callAsIs } = scene(t, { state: 'code' });
  await callAsIs('build', { name: 'sum', task: 'Add a sum', approval: APPROVAL });
  await callAsIs('build', { name: 'sum' });
  assert.deepEqual(started, ['sum', 'sum']);
});

test('the agent in chat reads how a task is retold before it calls the tool', async (t) => {
  const { tools } = await scene(t).ask('tools/list');
  const { description, inputSchema } = tools.find(({ name }) => name === 'build');
  for (const part of [/own words/, /what/i, /why/, /not included/, /when it is done/, /questions/, /list of parts/]) {
    assert.match(description, part);
  }
  assert.match(inputSchema.properties.approval.description, /user/);
});

test('the terminal needs a finished setup', async (t) => {
  const { repository } = scene(t);
  const request = { method: 'tools/call', params: { name: 'terminal', arguments: { command: 'ls' } } };
  const { content, isError } = await answerTo(request, { repository, agents: [] });
  assert.equal(isError, true);
  assert.match(content[0].text, /needs a finished setup/);
});
