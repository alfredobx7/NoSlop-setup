import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { watch } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Repository } from '../checks/git.mjs';
import { addToQueue, waitingTasks } from '../skills/noslop-setup/scripts/builds/queue.mjs';
import { readBuild, saveBuild } from '../skills/noslop-setup/scripts/builds/records.mjs';
import { startNext } from '../skills/noslop-setup/scripts/builds/start.mjs';
import { answerTo } from '../skills/noslop-setup/scripts/builds/tools.mjs';
import { claimTurn, portOf } from '../skills/noslop-setup/scripts/builds/turn.mjs';
import { createProject } from './temporary-project.mjs';

const RUN_BUILD = fileURLToPath(new URL('../skills/noslop-setup/scripts/builds/run-build.mjs', import.meta.url));
const SETTINGS = { base: 'origin/main', tools: ['biome'], tests: { all: 'node --test', file: ['node', '--test'] } };
const LONGEST_WAIT = 30_000;
const APPROVAL = 'Yes, build all of it';
const PARTS = ['one', 'two', 'three'].map((name) => ({ name, task: `Build part ${name}` }));

function scene(t, { endOf = () => 'done' } = {}) {
  const project = createProject(t);
  project.write('checks/settings.json', JSON.stringify(SETTINGS));
  const repository = new Repository(project.folder);
  const started = [];
  const queueIsEmpty = Promise.withResolvers();
  const run = async (name) => {
    started.push(name);
    const release = await claimTurn(repository, name);
    saveBuild(repository, { ...readBuild(repository, name), state: endOf(name) });
    await release();
    await startNext(repository, run);
    if (waitingTasks(repository).length === 0) queueIsEmpty.resolve();
  };
  const call = async (name, given = {}) => {
    const params = { name, arguments: given };
    const answer = await answerTo(
      { method: 'tools/call', params },
      { repository, agents: ['claude', 'codex'], run, start: run },
    );
    return { text: answer.content[0].text, isError: Boolean(answer.isError) };
  };
  const waiting = () => waitingTasks(repository).map(({ name }) => name);
  return { project, repository, started, call, waiting, queueIsEmpty: queueIsEmpty.promise };
}

async function busyScene(t, given) {
  const all = scene(t, given);
  const release = await claimTurn(all.repository, 'other');
  t.after(release);
  return { ...all, release };
}

test('an approved list is saved at once and built in order, one at a time', async (t) => {
  const { repository, started, call, waiting, queueIsEmpty } = scene(t, {
    endOf: (name) => (name === 'two' ? 'stopped' : 'done'),
  });
  const { text, isError } = await call('queue', { tasks: PARTS, approval: APPROVAL });
  assert.equal(isError, false, text);
  assert.match(text, /one, two, three[\s\S]*start by themselves/);
  await queueIsEmpty;
  assert.deepEqual(started, ['one', 'two', 'three']);
  assert.deepEqual(waiting(), []);
  assert.equal(readBuild(repository, 'two').state, 'stopped');
  const { task, approval, agent, state } = readBuild(repository, 'three');
  assert.deepEqual([task, approval, agent, state], ['Build part three', APPROVAL, 'claude', 'done']);
});

test('a list with one wrong part saves nothing', async (t) => {
  const { started, call, waiting } = scene(t);
  const wrong = [
    { tasks: PARTS },
    { tasks: PARTS, approval: ' ' },
    { tasks: [], approval: APPROVAL },
    { approval: APPROVAL },
    { tasks: [...PARTS, { name: 'four' }], approval: APPROVAL },
    { tasks: [...PARTS, { name: '../four', task: 'Leave the folder' }], approval: APPROVAL },
    { tasks: [...PARTS, { name: 'main', task: 'Change main' }], approval: APPROVAL },
    { tasks: [...PARTS, { name: 'four', task: 'Use another agent', agent: 'other' }], approval: APPROVAL },
    { tasks: [...PARTS, PARTS[0]], approval: APPROVAL },
  ];
  for (const given of wrong) assert.equal((await call('queue', given)).isError, true, JSON.stringify(given));
  assert.deepEqual([started, waiting()], [[], []]);
});

test('a task that waits is shown, keeps its place and can be removed', async (t) => {
  const { started, call, waiting } = await busyScene(t);
  await call('queue', { tasks: PARTS, approval: APPROVAL });
  await call('build', { name: 'one' });
  assert.deepEqual(waiting(), ['one', 'two', 'three']);
  assert.match((await call('status')).text, /one, two, three/);
  assert.equal((await call('build', { name: 'one', task: 'Something else', approval: APPROVAL })).isError, true);
  assert.match((await call('cancel', { name: 'two' })).text, /two was removed/);
  for (const name of ['two', 'other', '../one', undefined])
    assert.equal((await call('cancel', { name })).isError, true);
  assert.deepEqual(waiting(), ['one', 'three']);
  assert.deepEqual(started, []);
});

test('a queue that stands still says so, and goes on with the next call', async (t) => {
  const { repository, started, call, waiting, queueIsEmpty } = scene(t);
  for (const part of PARTS) addToQueue(repository, { ...part, approval: APPROVAL, agent: 'claude' });
  assert.match((await call('status')).text, /Nothing is running/);
  await call('build', { name: 'one' });
  await queueIsEmpty;
  assert.deepEqual(started, ['one', 'two', 'three']);
  assert.deepEqual(waiting(), []);
});

test('a task that is running is not put in the queue again', async (t) => {
  const { repository, call, waiting } = await busyScene(t);
  saveBuild(repository, { name: 'other', task: 'Build it', agent: 'claude', state: 'code', starts: 1 });
  assert.match((await call('build', { name: 'other' })).text, /running now/);
  const tasks = [{ name: 'other', task: 'Build it' }];
  assert.equal((await call('queue', { tasks, approval: APPROVAL })).isError, true);
  assert.deepEqual(waiting(), []);
});

test('a task that cannot start tells why and does not hold up the next', async (t) => {
  const { repository, started } = scene(t);
  saveBuild(repository, { name: 'one', task: 'Build part one', agent: 'claude', state: 'code', starts: 5 });
  for (const part of PARTS) addToQueue(repository, { ...part, approval: APPROVAL, agent: 'claude' });
  await startNext(repository, async (name) => started.push(name));
  assert.deepEqual(started, ['two']);
  assert.match(readBuild(repository, 'one').note, /not started from the queue[\s\S]*5 times/);
});

test('a port that nobody answers on is told, and nothing is promised', async (t) => {
  const { repository, call, waiting } = scene(t);
  const server = createServer((socket) => socket.destroy()).listen(portOf(repository), '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  for (const [name, given] of [
    ['build', { ...PARTS[0], approval: APPROVAL }],
    ['queue', { tasks: PARTS, approval: APPROVAL }],
  ]) {
    const { text, isError } = await call(name, given);
    assert.equal(isError, true, text);
    assert.ok(text.includes(String(portOf(repository))), text);
  }
  assert.deepEqual(waiting(), []);
});

test('a finished task is answered while another one runs', async (t) => {
  const { repository, call, waiting } = await busyScene(t);
  saveBuild(repository, { ...PARTS[0], agent: 'claude', state: 'done', starts: 1, result: 'The link' });
  assert.match((await call('build', { name: 'one' })).text, /The link/);
  assert.deepEqual(waiting(), []);
});

test('a new round that began before the computer stopped goes on in the same round', async (t) => {
  const { repository, started } = scene(t);
  saveBuild(repository, { ...PARTS[0], agent: 'claude', state: 'code', starts: 1 });
  addToQueue(repository, { ...PARTS[0], agent: 'claude', continue: true });
  await startNext(repository, async (name) => started.push(name));
  assert.deepEqual(started, ['one']);
  assert.equal(readBuild(repository, 'one').starts, 2);
});

async function endOfTask(repository, name) {
  const folder = join(repository.commonFolder, 'noslop', 'builds');
  const isOver = () => Boolean(readBuild(repository, name)?.problem);
  const changes = watch(folder, { signal: AbortSignal.timeout(LONGEST_WAIT) });
  if (isOver()) return;
  for await (const _ of changes) if (isOver()) return;
}

async function runProgram(project, name) {
  await once(spawn(process.execPath, [RUN_BUILD, name], { cwd: project.folder, stdio: 'ignore' }), 'close');
}

test('the program that ends one task starts the next', async (t) => {
  const { project, repository } = scene(t);
  project.commit('Start');
  saveBuild(repository, { name: 'sum', task: 'Add a sum', agent: 'claude', state: 'done', starts: 1 });
  addToQueue(repository, { ...PARTS[0], approval: APPROVAL, agent: 'claude' });
  await runProgram(project, 'sum');
  await endOfTask(repository, 'one');
  const { starts, approval, problem } = readBuild(repository, 'one');
  assert.deepEqual([starts, approval], [1, APPROVAL]);
  assert.match(problem, /origin/);
  assert.deepEqual(waitingTasks(repository), []);
});

test('a problem on the computer pauses the queue, and every task keeps its place', async (t) => {
  const { project, repository, call, waiting, started, queueIsEmpty } = scene(t);
  project.commit('Start');
  const [first, ...others] = PARTS;
  saveBuild(repository, { ...first, approval: APPROVAL, agent: 'claude', state: 'tests', starts: 1 });
  for (const part of others) addToQueue(repository, { ...part, approval: APPROVAL, agent: 'claude' });
  await runProgram(project, 'one');
  assert.deepEqual(waiting(), ['one', 'two', 'three']);
  assert.equal(readBuild(repository, 'two'), null);
  assert.match((await call('status')).text, /origin[\s\S]*The queue is paused[\s\S]*Nothing is running/);
  await call('build', { name: 'one' });
  await queueIsEmpty;
  assert.deepEqual(started, ['one', 'two', 'three']);
});
