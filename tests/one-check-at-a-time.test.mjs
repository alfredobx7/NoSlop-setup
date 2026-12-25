import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { inTurn } from '../skills/noslop-setup/templates/shared/checks/one-at-a-time.mjs';
import { createWithFiles, minimalSettings, useVariables } from './environment-dashboard.mjs';

const MODULE = new URL('../skills/noslop-setup/templates/shared/checks/one-at-a-time.mjs', import.meta.url).href;
const CHECK = fileURLToPath(new URL('../skills/noslop-setup/templates/shared/checks/check.mjs', import.meta.url));
const CAN_HANG = { timeout: 120_000 };
const FILES = { 'gitleaks.toml': '[extend]\nuseDefault = true\n', 'checks/settings.json': minimalSettings() };

const portOf = (server) => Object(server.address()).port;

async function serverOn(t, onConnection) {
  const open = new Set();
  const server = createServer((socket) => {
    open.add(socket.on('error', () => open.delete(socket)));
    onConnection(socket);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    for (const socket of open) {
      socket.destroy();
    }
  });
  return portOf(server);
}

async function firstLineWith(stream, text) {
  const lines = createInterface({ input: stream });
  for await (const line of lines) {
    if (line.includes(text)) {
      stream.resume();
      return line;
    }
  }
  return null;
}

async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = portOf(server);
  server.close();
  await once(server, 'close');
  return port;
}

const WAITS_FOREVER = "new Promise(() => process.send('has the turn'))";
const TOO_BUSY_TO_ANSWER =
  "process.send('has the turn', () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0)), new Promise(() => {})";

async function otherCheck(t, port, work = WAITS_FOREVER) {
  const program = `
    import { inTurn } from ${JSON.stringify(MODULE)};
    await inTurn('webshop', () => (${work}), { port: ${port} });`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', program], {
    env: { ...process.env, NOSLOP_HAS_TURN: '' },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  t.after(() => child.kill('SIGKILL'));
  await once(child, 'message');
  return child;
}

const withoutTurn = (t) => useVariables(t, { NOSLOP_HAS_TURN: undefined });

for (const [name, work] of Object.entries({
  'that runs': WAITS_FOREVER,
  'that is too busy to answer': TOO_BUSY_TO_ANSWER,
})) {
  test(`a check waits for one ${name}, and goes on at once when that one is killed`, CAN_HANG, async (t) => {
    withoutTurn(t);
    const port = await freePort();
    const other = await otherCheck(t, port, work);
    const events = [];
    const told = Promise.withResolvers();
    const tell = (text) => {
      events.push(text);
      told.resolve();
    };
    const waiting = inTurn('blog', () => events.push('started'), { port, tell });
    await told.promise;
    assert.equal(events.length, 1);
    assert.match(events[0], /webshop/);
    other.kill('SIGKILL');
    await waiting;
    assert.equal(events.at(-1), 'started');
  });
}

test('many checks that start together run one by one, also when one fails', CAN_HANG, async (t) => {
  withoutTurn(t);
  const port = await freePort();
  let running = 0;
  let most = 0;
  const work = (index) => async () => {
    running += 1;
    most = Math.max(most, running);
    await once(createServer().listen(0, '127.0.0.1').unref(), 'listening');
    running -= 1;
    assert.notEqual(index, 1, 'This one fails');
    return index;
  };
  const results = await Promise.allSettled(
    [0, 1, 2, 3].map((index) => inTurn('blog', work(index), { port, tell() {} })),
  );
  assert.equal(most, 1);
  assert.deepEqual(
    results.map(({ status }) => status),
    ['fulfilled', 'rejected', 'fulfilled', 'fulfilled'],
  );
});

test('a check inside a check does not wait for itself', CAN_HANG, async (t) => {
  withoutTurn(t);
  const port = await freePort();
  const inner = () => inTurn('blog', () => 'inner is done', { port });
  assert.equal(await inTurn('blog', inner, { port }), 'inner is done');
});

const OTHER_PROGRAMS = {
  'that answers': (socket) => socket.write('HTTP/1.1 400 Bad Request\r\n\r\n'),
  'that is silent': () => {},
  'that hangs up': (socket) => socket.destroy(),
};

for (const [name, onConnection] of Object.entries(OTHER_PROGRAMS)) {
  test(`another program on the port ${name} never stops a check`, CAN_HANG, async (t) => {
    withoutTurn(t);
    const port = await serverOn(t, onConnection);
    const told = [];
    assert.equal(await inTurn('blog', () => 'done', { port, tell: (text) => told.push(text) }), 'done');
    assert.match(told.join('\n'), new RegExp(`Port ${port} is used by another program`));
  });
}

test('the name of the other project is cut, and cannot change the terminal', CAN_HANG, async (t) => {
  withoutTurn(t);
  const connections = [];
  const greetOnlyTheFirst = (socket) =>
    connections.push(socket) === 1
      ? socket.write(`noslop-check:web\u001b[31mshop\u0007${'x'.repeat(500)}\n`)
      : socket.destroy();
  const port = await serverOn(t, greetOnlyTheFirst);
  const told = [];
  const tell = (text) => {
    told.push(text);
    connections[0].destroy();
  };
  await inTurn('blog', () => 'done', { port, tell });
  assert.equal(
    told[0],
    `A full check of web31mshop${'x'.repeat(70)} is running on this computer. This one starts when it is done.`,
  );
});

test('a wrong port in the settings of the computer is named', CAN_HANG, async (t) => {
  useVariables(t, { NOSLOP_HAS_TURN: undefined, NOSLOP_CHECK_PORT: 'abc' });
  await assert.rejects(
    inTurn('blog', () => 'done'),
    /NOSLOP_CHECK_PORT is a whole number/,
  );
});

test('a full check waits for its turn, but a fast one does not', CAN_HANG, async (t) => {
  withoutTurn(t);
  const project = createWithFiles(t, FILES);
  const port = await freePort();
  const variables = { NOSLOP_HAS_TURN: '', NOSLOP_CHECK_PORT: `${port}` };
  const other = await otherCheck(t, port);
  const check = spawn(process.execPath, [CHECK], {
    cwd: project.folder,
    env: { ...process.env, ...variables },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  assert.ok(await firstLineWith(check.stderr, 'webshop'), 'The check never said that it waits');
  assert.equal(project.runCheck('check.mjs', variables, '--fast').status, 0);
  assert.equal(check.exitCode, null);
  other.kill('SIGKILL');
  assert.deepEqual(await once(check, 'close'), [0, null]);
});
