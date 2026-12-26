import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readLog, whatIsLeft } from './gatekeeper-checks-scene.mjs';
import { branchOnOrigin, publishScene } from './gatekeeper-publish-scene.mjs';
import { agentRuns, folderOf, sbxRuns } from './gatekeeper-reviewer-scene.mjs';
import { assertRefused, TASK } from './gatekeeper-scene.mjs';

const JUDGE = fileURLToPath(
  new URL('../skills/noslop-setup/templates/shared/checks/gatekeeper/judge.mjs', import.meta.url),
);

const signalsInside = (port) => `import { once } from 'node:events';
import { connect } from 'node:net';
import { basename } from 'node:path';
if (basename(process.argv[1] ?? '') === 'judge.mjs') {
  const test = connect(${port}, '127.0.0.1', () => test.write('judge'));
  test.unref();
  test.on('error', () => {});
  test.on('data', () => {
    process.emit('SIGINT', 'SIGINT');
    test.write('done');
  });
  await once(test, 'connect');
}
`;

const waiting = (port) => `await new Promise((release) => {
  const test = connect(${port}, '127.0.0.1', () => test.write('wait'));
  for (const event of ['data', 'close', 'error']) test.on(event, release);
});
`;

function addWaiting(scene, file, port, condition) {
  const code = readFileSync(scene.at(file), 'utf8');
  const wait = `if (${condition}) {\n${waiting(port)}}\n`;
  const start = code.indexOf('appendFileSync(join(');
  const end = code.indexOf('\n', start) + 1;
  scene.write(file, `import { connect } from 'node:net';\n${code.slice(0, end)}${wait}${code.slice(end)}`);
}

const MOMENTS = {
  'the reviewer works': (scene, port) => addWaiting(scene, 'fake reviewer.mjs', port, "args.includes('claude')"),
  'origin takes the push': (scene, port) => {
    scene.write('hook.mjs', `import { connect } from 'node:net';\n${waiting(port)}process.exit();\n`);
    const command = [process.execPath, scene.at('hook.mjs')].map((path) => `'${path.replaceAll('\\', '/')}'`);
    scene.write('origin/.git/hooks/pre-receive', `#!/bin/sh\nexec ${command.join(' ')}\n`);
    chmodSync(scene.at('origin', '.git', 'hooks', 'pre-receive'), 0o755);
  },
  'the pull request is opened': (scene, port) => addWaiting(scene, 'fake gh.mjs', port, "args[1] === 'create'"),
};

async function listen(t) {
  const server = createServer();
  const sockets = [];
  let judge;
  let waiter;
  server.on('connection', (socket) => {
    sockets.push(socket.on('error', () => {}));
    socket.on('data', (data) => {
      if (String(data) === 'judge') judge = socket;
      if (String(data) === 'wait') {
        waiter = socket;
        judge.write('stop');
      }
      if (String(data) === 'done') waiter.end('go');
    });
  });
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    server.close();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = Object(server.address());
  return port;
}

async function judgeAndStop(scene, port) {
  scene.write('signals.mjs', signalsInside(port));
  const options = `${scene.env.NODE_OPTIONS} --import=${pathToFileURL(scene.at('signals.mjs')).href}`;
  const child = spawn(process.execPath, [JUDGE, TASK, '--publish'], {
    cwd: scene.at('project'),
    env: { ...scene.env, NODE_OPTIONS: options },
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => (output += data));
  const [status] = await once(child, 'close');
  return { status, output };
}

for (const [name, prepare] of Object.entries(MOMENTS)) {
  test(`stops by hand while ${name}`, async (t) => {
    const scene = publishScene(t);
    const port = await listen(t);
    prepare(scene, port);
    const [, worktrees] = whatIsLeft(scene).others;
    assertRefused(await judgeAndStop(scene, port), /stopped by hand/, 2);
    assert.ok(['', scene.built].includes(branchOnOrigin(scene)));
    assert.equal(whatIsLeft(scene).others[1], worktrees);
    assert.equal(readLog(scene).at(-1).result, 'not judged');
    if (name === 'the reviewer works') {
      assert.equal(branchOnOrigin(scene), '');
      const folder = folderOf(agentRuns(scene)[0]);
      const removals = sbxRuns(scene).filter(({ args }) => args.at(-1) === folder && args.join(' ').includes('rm -rf'));
      assert.equal(removals.length, 1);
    }
  });
}
