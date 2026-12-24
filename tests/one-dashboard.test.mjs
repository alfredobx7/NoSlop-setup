import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { Dashboard } from '../skills/noslop-setup/templates/shared/checks/dashboard-server.mjs';
import { createWithFiles, minimalSettings, serve } from './environment-dashboard.mjs';

const LONGEST_START = 9000;
const SERVER = new URL('../skills/noslop-setup/templates/shared/checks/dashboard-server.mjs', import.meta.url).href;
const SAVE_WHAT_OPENS = JSON.stringify([process.execPath, '-e', "require('fs').writeFileSync('opened.txt', '')"]);
const FILES = { 'gitleaks.toml': '[extend]\nuseDefault = true\n', 'checks/settings.json': minimalSettings() };

const portOf = (server) => Object(server.address()).port;

async function freePort(t) {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const port = portOf(server);
  server.close();
  return port;
}

async function busyDashboard(t, project, port) {
  const program = `
    import { Dashboard } from ${JSON.stringify(SERVER)};
    await new Dashboard(${JSON.stringify(project.folder)}).start([${port}]);
    process.send('busy', () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0));`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', program], {
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  t.after(async () => {
    child.kill();
    await once(child, 'exit');
  });
  await once(child, 'message');
}

async function silentProgram(t) {
  const open = new Set();
  const server = createServer((socket) => open.add(socket.on('error', () => open.delete(socket))));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    for (const socket of open) {
      socket.destroy();
    }
  });
  return portOf(server);
}

test('a dashboard that is busy does not get a second one next to it', async (t) => {
  const project = createWithFiles(t, FILES);
  const busy = await freePort(t);
  await busyDashboard(t, project, busy);
  const second = new Dashboard(project.folder);
  t.after(() => second.close());
  const ports = [busy, await freePort(t)];
  const { isStarted, port } = await second.start(ports);
  assert.deepEqual({ isStarted, port }, { isStarted: false, port: busy });
  assert.deepEqual(await second.find(ports), [busy]);
});

test('a silent program on the port does not stop the dashboard, not even on the port it had before', async (t) => {
  const project = createWithFiles(t, FILES);
  const silent = await silentProgram(t);
  const free = await freePort(t);
  const { pid: ended } = spawnSync(process.execPath, ['-e', '']);
  project.write('.checks/dashboard.json', JSON.stringify({ port: silent, processId: ended }));
  const dashboard = new Dashboard(project.folder);
  t.after(() => dashboard.close());
  const before = performance.now();
  const { isStarted, port } = await dashboard.start([silent, free]);
  assert.deepEqual({ isStarted, port }, { isStarted: true, port: free });
  assert.ok(performance.now() - before < LONGEST_START, 'The hook that starts the dashboard is stopped after 10 s');
});

test('a check does not open a page of its own', (t) => {
  const project = createWithFiles(t, FILES);
  const { output } = project.runCheck('check.mjs', { NOSLOP_BROWSER: SAVE_WHAT_OPENS });
  assert.match(output, /^GREEN/m);
  assert.equal(existsSync(join(project.folder, 'opened.txt')), false);
});

test('every page says which project it belongs to, in the tab and at the top', async (t) => {
  const project = createWithFiles(t, FILES);
  const { open } = await serve(t, project);
  const name = basename(project.folder);
  const assertNamed = (text) => {
    assert.ok(text.includes(`<title>${name}: `), text.match(/<title>.*/)[0]);
    assert.match(text, new RegExp(`<p class="brand"><b>${name}</b>`));
  };
  assert.ok((await open('/')).text.includes(`<title>${name}: `));
  project.runCheck('check.mjs');
  const [run] = readdirSync(join(project.folder, '.checks/runs')).filter((file) => file.endsWith('.html'));
  for (const path of ['/', `/runs/${run}`, '/environment']) {
    assertNamed((await open(path)).text);
  }
  assertNamed(project.read('.checks/latest.html'));
});
