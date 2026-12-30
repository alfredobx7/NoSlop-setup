import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { connect, createServer } from 'node:net';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { Repository } from '../checks/git.mjs';
import { claimTurn, portOf, whoseTurn } from '../skills/noslop-setup/scripts/builds/turn.mjs';
import { createProject } from './temporary-project.mjs';

test('only one program has the turn, and it is free again when that program dies', async (t) => {
  const project = createProject(t);
  const repository = new Repository(project.folder);
  const load = (file) => JSON.stringify(new URL(file, import.meta.url).href);
  const code = `
    const { Repository } = await import(${load('../checks/git.mjs')});
    const { claimTurn } = await import(${load('../skills/noslop-setup/scripts/builds/turn.mjs')});
    await claimTurn(new Repository(process.cwd()), 'other');
    console.log('has the turn');`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { cwd: project.folder });
  await once(createInterface({ input: child.stdout }), 'line');
  assert.equal(await whoseTurn(repository), 'other');
  assert.equal(await claimTurn(repository, 'sum'), null);
  child.kill('SIGKILL');
  await once(child, 'close');
  assert.equal(await whoseTurn(repository), null);
  const release = await claimTurn(repository, 'sum');
  assert.equal(await whoseTurn(repository), 'sum');
  await release();
});

test('a program that keeps talking to the port does not stop the end of a turn', async (t) => {
  const repository = new Repository(createProject(t).folder);
  const release = await claimTurn(repository, 'sum');
  const socket = connect({ port: portOf(repository), host: '127.0.0.1', allowHalfOpen: true });
  socket.on('error', () => socket.destroy());
  t.after(() => socket.destroy());
  await once(socket, 'connect');
  socket.write('x'.repeat(100_000));
  await once(socket, 'data');
  await release();
  assert.equal(await whoseTurn(repository), null);
});

async function answering(t, repository, answers) {
  const server = createServer((socket) => {
    socket.on('error', () => socket.destroy());
    const answer = answers.length > 1 ? answers.shift() : answers[0];
    if (answer === null) socket.destroy();
    else socket.end(answer);
  });
  server.listen(portOf(repository), '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
}

test('a connection that is cut is tried once more', async (t) => {
  const repository = new Repository(createProject(t).folder);
  const other = await claimTurn(repository, 'sum');
  const socket = connect({ port: portOf(repository), host: '127.0.0.1' });
  const [greeting] = await once(socket, 'data');
  await other();
  await answering(t, repository, [null, greeting.toString()]);
  assert.equal(await whoseTurn(repository), 'sum');
});

test('a task in another project and another program are told apart', async (t) => {
  const repository = new Repository(createProject(t).folder);
  const answers = ['noslop-build:0123456789abcdef:theirs'];
  await answering(t, repository, answers);
  await assert.rejects(whoseTurn(repository), /another project/);
  answers[0] = 'HTTP/1.1 400 Bad Request';
  await assert.rejects(whoseTurn(repository), /another program/);
});

test('a port where nobody answers is not blamed on another program', async (t) => {
  const repository = new Repository(createProject(t).folder);
  await answering(t, repository, [null]);
  await assert.rejects(whoseTurn(repository), /nobody answers/);
});

test('a program that never stops talking is not read to the end', async (t) => {
  const repository = new Repository(createProject(t).folder);
  let sent = 0;
  const server = createServer((socket) => {
    socket.on('error', () => socket.destroy());
    const talk = () => {
      while (!socket.destroyed && socket.write('x'.repeat(65_536))) sent += 1;
    };
    socket.on('drain', talk);
    talk();
  });
  server.listen(portOf(repository), '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  await assert.rejects(whoseTurn(repository), /another program/);
  assert.ok(sent < 1000, `${sent} parts were sent`);
});
