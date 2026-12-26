import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { on, once } from 'node:events';
import { readdirSync, realpathSync } from 'node:fs';
import { createServer } from 'node:net';
import { basename, isAbsolute, join, relative, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkedCommits, GOOD, sceneWithChecks } from './gatekeeper-checks-scene.mjs';
import { assertRefused, TASK } from './gatekeeper-scene.mjs';

const JUDGE = fileURLToPath(
  new URL('../skills/noslop-setup/templates/shared/checks/gatekeeper/judge.mjs', import.meta.url),
);

const signalInside = (port) => `import { once } from 'node:events';
import { connect } from 'node:net';
import { basename } from 'node:path';
if (basename(process.argv[1] ?? '') === 'judge.mjs') {
  const test = connect(${port}, '127.0.0.1');
  await once(test, 'connect');
  test.unref();
  test.on('error', () => {});
  test.on('data', () => process.emit('SIGINT', 'SIGINT') || process.exit(1));
}
`;

const copyFoldersIn = (folder) =>
  readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((path) =>
    basename(path).startsWith('noslop-copy-'),
  );

async function stopDuringTests(t) {
  const scene = sceneWithChecks(t);
  const server = createServer();
  const sockets = [];
  server.on('connection', (socket) => sockets.push(socket.on('error', () => {})));
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    server.close();
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  scene.write('signal.mjs', signalInside(address.port));
  scene.write('tests-wait-on-port', String(address.port));
  scene.build(GOOD);
  const NODE_OPTIONS = `${new Map(Object.entries(scene.env)).get('NODE_OPTIONS')} --import=${pathToFileURL(scene.at('signal.mjs')).href}`;
  const connections = on(server, 'connection');
  const env = { ...scene.env, NODE_OPTIONS };
  const child = spawn(process.execPath, [JUDGE, TASK], { cwd: scene.at('project'), env });
  const output = [];
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => output.push(chunk));
  const ended = once(child, 'close').finally(() => connections.return());
  const nextConnection = async () => {
    const { done, value } = await connections.next();
    assert.ok(!done, `The gatekeeper ended too early: ${Buffer.concat(output)}`);
    return value[0];
  };
  const judge = await nextConnection();
  const [report] = await once(await nextConnection(), 'data');
  const temporary = realpathSync(scene.at('temporary files'));
  const copiesAtSignal = copyFoldersIn(temporary);
  const [checked] = checkedCommits(scene);
  const [ownedByGatekeeper] = relative(temporary, checked.folder).split(sep);
  const owned = join(temporary, ownedByGatekeeper);
  const given = JSON.parse(String(report)).temporary.map((entry) => ({
    ...entry,
    fromOwned: entry.exists ? relative(owned, realpathSync(entry.path)) : '..',
  }));
  judge.write('stop');
  const [status] = await ended;
  return { temporary, copiesAtSignal, given, run: { status, output: String(Buffer.concat(output)) } };
}

test('leaves nothing in the temporary folder after a stop while the tests run', async (t) => {
  const { temporary, copiesAtSignal, run } = await stopDuringTests(t);
  assert.ok(copiesAtSignal.length >= 2, `The copy of the checks did not exist at the signal: ${copiesAtSignal}`);
  assertRefused(run, /stopped by hand/, 2);
  assert.deepEqual(readdirSync(temporary), []);
});

test('gives the checks temporary folders inside the folder of the gatekeeper', async (t) => {
  const { given } = await stopDuringTests(t);
  for (const { name, path, exists, fromOwned } of given) {
    assert.ok(exists, `${name} does not exist: ${path}`);
    assert.ok(fromOwned.split(sep)[0] !== '..' && !isAbsolute(fromOwned), `${name} is outside: ${path}`);
  }
});
