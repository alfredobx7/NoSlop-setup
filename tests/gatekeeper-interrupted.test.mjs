import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { on, once } from 'node:events';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { GOOD, readLog, sceneWithChecks } from './gatekeeper-checks-scene.mjs';
import { assertRefused, TASK } from './gatekeeper-scene.mjs';

const JUDGE = fileURLToPath(
  new URL('../skills/noslop-setup/templates/shared/checks/gatekeeper/judge.mjs', import.meta.url),
);
const BY_HAND = /stopped by hand/;
const SIGNALS = [['SIGINT'], ['SIGTERM'], ['SIGHUP'], ['SIGINT', 'SIGINT', 'SIGTERM']];

const signalsInside = (port) => `import { once } from 'node:events';
import { connect } from 'node:net';
import { basename } from 'node:path';
if (basename(process.argv[1] ?? '') === 'judge.mjs') {
  const test = connect(${port}, '127.0.0.1');
  await once(test, 'connect');
  test.unref();
  test.on('error', () => {});
  test.on('data', (signals) => {
    for (const signal of String(signals).split(' ')) {
      if (!process.emit(signal, signal)) process.exit(1);
    }
  });
}
`;

const waitingProgram = (port, endings) => `import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';
import { connect } from 'node:net';
const folder = process.cwd();
const test = connect(${port}, '127.0.0.1', () => test.write(String(process.pid)));
for (const event of ['data', 'close', 'error']) test.on(event, () => process.exit());
process.on('SIGTERM', () => {
  spawnSync(process.execPath, ['--version']);
  appendFileSync(${JSON.stringify(endings)}, existsSync(folder) ? 'folder is there ' : 'folder is gone ');
  process.exit();
});
`;

const inShell = (scene) =>
  [process.execPath, scene.at('waiting.mjs')].map((path) => `'${path.replaceAll('\\', '/')}'`).join(' ');

const MOMENTS = {
  'the newest main is fetched': (scene) =>
    scene.git('project', ['config', 'remote.origin.uploadpack', `${inShell(scene)}; git-upload-pack`]),
  'the worktree is made': (scene) => {
    scene.write('project/.git/info/attributes', 'code.mjs filter=waiting\n');
    scene.git('project', ['config', 'filter.waiting.smudge', `${inShell(scene)}; cat`]);
  },
  'the sandbox wakes': (scene) => {
    scene.env.NOSLOP_SBX = JSON.stringify([process.execPath, scene.at('waiting.mjs')]);
  },
  'the checks run': (scene) => {
    scene.commit('origin', { 'checks/check.mjs': readFileSync(scene.at('waiting.mjs'), 'utf8') });
    scene.git('sandbox', ['fetch', '--quiet']);
  },
};

async function listen(t) {
  const server = createServer();
  const sockets = [];
  server.on('connection', (socket) => sockets.push(socket.on('error', () => {})));
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    server.close();
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  return server;
}

async function interrupt(t, { moment, signals, gitWaits }) {
  const scene = sceneWithChecks(t);
  const server = await listen(t);
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  scene.write('signals.mjs', signalsInside(address.port));
  scene.write('waiting.mjs', waitingProgram(address.port, scene.at('endings.txt')));
  MOMENTS[moment](scene);
  scene.build(GOOD);
  const before = scene.whatPeopleSee();
  const NODE_OPTIONS = `${new Map(Object.entries(scene.env)).get('NODE_OPTIONS')} --import=${pathToFileURL(scene.at('signals.mjs')).href}`;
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
  const program = await nextConnection();
  const [pid] = await once(program, 'data');
  if (gitWaits) server.on('connection', (nextProgram) => nextProgram.write('go on'));
  judge.write(signals.join(' '), () => gitWaits && program.write('go on'));
  const [status] = await ended;
  return { scene, before, pid: Number(String(pid)), run: { status, output: String(Buffer.concat(output)) } };
}

function assertStoppedByHand({ scene, before, pid, run }) {
  assertRefused(run, BY_HAND, 2);
  const [line, ...others] = readLog(scene);
  assert.deepEqual([line.result, others], ['not judged', []]);
  assert.match(line.reason, BY_HAND);
  assert.equal(existsSync(scene.memory('attempts', TASK, '1.json')), false);
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  const endings = scene.at('endings.txt');
  if (existsSync(endings)) assert.doesNotMatch(readFileSync(endings, 'utf8'), /gone/);
  assert.deepEqual(readdirSync(scene.at('temporary files')), []);
  assert.deepEqual(scene.whatPeopleSee(), before);
}

const cleansUp = (moment, signals, gitWaits) =>
  test(`cleans up and gives the attempt back after ${signals.join(' and ')} while ${moment}`, async (t) =>
    assertStoppedByHand(await interrupt(t, { moment, signals, gitWaits })));

for (const signals of SIGNALS) {
  cleansUp('the sandbox wakes', signals);
  cleansUp('the checks run', signals);
}
cleansUp('the newest main is fetched', ['SIGINT'], true);
cleansUp('the worktree is made', ['SIGINT'], true);
