import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Repository } from '../checks/git.mjs';
import { callScript } from '../skills/noslop-setup/scripts/builds/call-script.mjs';
import { waitingTasks } from '../skills/noslop-setup/scripts/builds/queue.mjs';
import { readBuild, saveBuild } from '../skills/noslop-setup/scripts/builds/records.mjs';
import { answerTo } from '../skills/noslop-setup/scripts/builds/tools.mjs';
import { claimTurn, portOf, whoseTurn } from '../skills/noslop-setup/scripts/builds/turn.mjs';
import { createProject } from './temporary-project.mjs';

const BUILDS = fileURLToPath(new URL('../skills/noslop-setup/scripts/builds/', import.meta.url));

test('a task that cannot start says why, and gives the turn to the next', async (t) => {
  const project = createProject(t);
  project.commit('Start');
  const repository = new Repository(project.folder);
  saveBuild(repository, { name: 'sum', task: 'Add a sum', agent: 'claude', state: 'tests', starts: 1 });
  project.runScript('builds/run-build.mjs', 'sum');
  const { state, problem } = readBuild(repository, 'sum');
  assert.equal(state, 'tests');
  assert.match(problem, /origin/);
  assert.equal(await whoseTurn(repository), null);
});

test('the output comes while the program runs, and its end is told', async (t) => {
  const project = createProject(t);
  project.write('talk.mjs', "console.log('one'); console.error('two'); process.exitCode = 2;");
  const seen = [];
  const options = { folder: project.folder, onLine: (line) => seen.push(line) };
  const { exitCode, output } = await callScript(`${project.folder}/talk.mjs`, [], options);
  assert.equal(exitCode, 2);
  assert.ok(seen.includes('one') && seen.includes('two'));
  assert.match(output, /one/);
});

test('two long reports go all the way to the chat', async (t) => {
  const project = createProject(t);
  project.write('talk.mjs', "for (let line = 1; line <= 85; line += 1) console.log('line ' + line + '.');");
  const { output } = await callScript(`${project.folder}/talk.mjs`, [], { folder: project.folder });
  assert.match(output, /line 1\./);
  const repository = new Repository(project.folder);
  saveBuild(repository, { name: 'sum', task: 'Add a sum', agent: 'claude', state: 'done', starts: 1, result: output });
  const params = { name: 'status', arguments: {} };
  const answer = await answerTo({ method: 'tools/call', params }, { repository, agents: ['claude'] });
  assert.match(JSON.stringify(answer), /line 1\./);
});

test('the server answers a client, and builds nothing without a yes to the gatekeeper', async (t) => {
  const project = createProject(t);
  const child = project.startInside([`${BUILDS}server.mjs`]);
  const lines = createInterface({ input: child.stdout });
  const ask = async (message) => {
    child.stdin.write(`${typeof message === 'string' ? message : JSON.stringify(message)}\n`);
    return JSON.parse((await once(lines, 'line'))[0]);
  };
  const { result } = await ask({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  assert.equal(result.serverInfo.name, 'noslop');
  assert.ok((await ask('not json')).error);
  child.stdin.write('null\n');
  assert.ok((await ask({ id: 2, method: 'unknown' })).error);
  const call = { name: 'build', arguments: { name: 'sum', task: 'Add a sum' } };
  const refused = await ask({ id: 3, method: 'tools/call', params: call });
  assert.equal(refused.result.isError, true);
  assert.match(refused.result.content[0].text, /gatekeeper/);
});

test('a task that lost the turn to another says so, and the start is not counted', async (t) => {
  const project = createProject(t);
  const repository = new Repository(project.folder);
  saveBuild(repository, { name: 'sum', task: 'Add a sum', agent: 'claude', state: 'tests', starts: 1 });
  const release = await claimTurn(repository, 'other');
  t.after(release);
  const child = spawn(process.execPath, [`${BUILDS}run-build.mjs`, 'sum'], { cwd: project.folder });
  await once(child, 'close');
  const { problem, starts } = readBuild(repository, 'sum');
  assert.match(problem, /other/);
  assert.equal(starts, 0);
  assert.deepEqual(
    waitingTasks(repository).map(({ name }) => name),
    ['sum'],
  );
});

test('a port that another program uses is explained, and the start is not counted', async (t) => {
  const project = createProject(t);
  const repository = new Repository(project.folder);
  saveBuild(repository, { name: 'sum', task: 'Add a sum', agent: 'claude', state: 'tests', starts: 1 });
  const server = createServer((socket) => socket.end('Another program')).listen(portOf(repository), '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  await once(spawn(process.execPath, [`${BUILDS}run-build.mjs`, 'sum'], { cwd: project.folder }), 'close');
  const { problem, starts } = readBuild(repository, 'sum');
  assert.match(problem, /another program/);
  assert.equal(starts, 0);
});

const TURNED_OFF =
  "import { appendFileSync } from 'node:fs'; appendFileSync(process.argv[2], process.argv.slice(3).join(' '));";

async function runWithSandbox(t, sandboxProgram) {
  const project = createProject(t);
  project.commit('Start');
  const repository = new Repository(project.folder);
  saveBuild(repository, { name: 'sum', task: 'Add a sum', agent: 'claude', state: 'code', starts: 1, box: 'my-box' });
  project.write('sbx.mjs', sandboxProgram);
  const [program, log] = ['sbx.mjs', 'calls.txt'].map((file) => `${project.folder}/${file}`);
  const env = { ...process.env, NOSLOP_SBX: JSON.stringify([process.execPath, program, log]) };
  await once(spawn(process.execPath, [`${BUILDS}run-build.mjs`, 'sum'], { cwd: project.folder, env }), 'close');
  return { project, repository };
}

test('the sandbox of a task is turned off when the work ends', async (t) => {
  const { project, repository } = await runWithSandbox(t, TURNED_OFF);
  assert.equal(project.read('calls.txt'), 'stop my-box');
  assert.equal(readBuild(repository, 'sum').note, undefined);
});

test('a sandbox that stays on is told to the user', async (t) => {
  const { repository } = await runWithSandbox(t, 'process.exitCode = 1;');
  const { problem, note } = readBuild(repository, 'sum');
  assert.match(problem, /origin/);
  assert.match(note, /at the end of the work[\s\S]*sbx ls[\s\S]*sbx stop my-box/);
  const params = { name: 'status', arguments: {} };
  const answer = await answerTo({ method: 'tools/call', params }, { repository, agents: ['claude'] });
  assert.match(JSON.stringify(answer), /sbx stop my-box/);
});
