import assert from 'node:assert/strict';
import { chmodSync, realpathSync } from 'node:fs';
import { delimiter } from 'node:path';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { Scene, assertRefused, lockedScene } from './gatekeeper-scene.mjs';

function protect(scene) {
  const consent = { agentMode: 'gatekeeper', agents: ['codex'], sandbox: 'docker' };
  scene.write('project/.git/noslop/setup.json', JSON.stringify({ records: { consent } }));
}

test('protected lock refuses an unregistered sandbox before waking it', (t) => {
  const scene = new Scene(t);
  protect(scene);
  assertRefused(scene.lock(), /registered private task/, 2);
  assert.equal(scene.sbxCalls(), '');
});

test('a previous lock cannot authorize an unregistered task after enabling protection', (t) => {
  const scene = lockedScene(t);
  scene.fallAsleep();
  protect(scene);
  assertRefused(scene.judge(), /registered private task/, 2);
  assert.equal(scene.sbxCalls(), '');
});

test('protected setup refuses work through the legacy launcher', (t) => {
  const scene = new Scene(t);
  protect(scene);
  scene.write('project/task.txt', 'Work privately');
  const result = scene.start('../agents/run-agent.mjs', ['--sandbox', 'box', '--task', 'task.txt']);
  assertRefused(result, /work.mjs/, 2);
  assert.equal(scene.sbxCalls(), '');
});

test('broken repository settings cannot reopen the legacy launcher', (t) => {
  const scene = new Scene(t);
  protect(scene);
  scene.write('project/task.txt', 'Work privately');
  scene.write('project/.git/config', '[broken');
  const result = scene.start('../agents/run-agent.mjs', ['--sandbox', 'box', '--task', 'task.txt']);
  assertRefused(result, /work.mjs/, 2);
  assert.equal(scene.sbxCalls(), '');
});

function registeredScene(t, { restoredUrl = undefined, currentId = 'original', allowed = false, agentTrial = 2 } = {}) {
  const scene = new Scene(t);
  const name = `noslop-${randomUUID()}`;
  const id = randomUUID();
  const consent = { agentMode: 'gatekeeper', agents: ['codex'], sandbox: 'docker' };
  const root = '.noslop/private-tasks';
  const project = realpathSync.native(scene.at('project'));
  scene.git('.', ['clone', '--quiet', 'origin', `${root}/source-123456`]);
  const source = realpathSync.native(scene.at(root, 'source-123456'));
  const base = scene.git('project', ['rev-parse', 'origin/main']);
  const task = { name, agent: 'codex', id: 'original', folder: '/private', project: source, base };
  const records = { consent, 'agent-sandbox': { state: 'done', id } };
  scene.write('project/.git/noslop/setup.json', JSON.stringify({ records }));
  scene.write(
    `${root}/verified-${id}.json`,
    JSON.stringify({
      project,
      ...(agentTrial ? { agentTrial } : {}),
      mode: 'gatekeeper',
      agents: consent.agents,
      sandbox: consent.sandbox,
    }),
  );
  scene.write(`${root}/${name}.json`, JSON.stringify({ task, mode: 'gatekeeper', owner: project }));
  scene.git('project', ['config', `remote.sandbox-${name}.url`, `/sandbox/${name}`]);
  scene.git('project', ['config', `remote.sandbox-${name}.uploadpack`, `sbx upload-pack '${name}'`]);
  scene.fallAsleep();
  const entry = {
    name,
    id: currentId,
    agent: 'codex',
    workspaces: [source],
    mounts: [`${source}:/run/sandbox/source:ro`],
    effective_working_dir: task.folder,
  };
  scene.write(
    'docker.cjs',
    `
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const entry = ${JSON.stringify(entry)};
const [command, ...args] = process.argv.slice(2);
fs.appendFileSync('calls.jsonl', command + '\\n');
if (command === 'policy') {
  console.log(JSON.stringify({ type: 'network', action: 'net:connect:tcp', target: args.at(-1), context: 'sandbox:' + entry.name, allowed: ${allowed}, deny_kind: 'explicit' }));
  process.exit(${allowed ? 0 : 1});
} else if (command === 'ls') {
  entry.status = fs.existsSync('asleep') ? 'stopped' : 'running';
  console.log(JSON.stringify([entry]));
} else if (command === 'exec' && args[0] === '-w' && args[1] === entry.effective_working_dir && args[2] === entry.name) {
  fs.renameSync('asleep', 'sandbox');
  execFileSync('git', ['-C', entry.workspaces[0], 'config', 'remote.sandbox-' + entry.name + '.url', ${JSON.stringify(restoredUrl ?? `/sandbox/${name}`)}]);
} else process.exit(1);
`,
  );
  scene.write(
    'fake.cjs',
    `
const child = require('node:child_process');
const spawn = child.spawn;
child.spawn = (program, args, options) => program === 'sbx'
  ? spawn(process.execPath, [require('node:path').join(__dirname, 'docker.cjs'), ...args], { ...options, env: { ...options.env, NODE_OPTIONS: '' } })
  : spawn(program, args, options);
require('node:module').syncBuiltinESMExports();
`,
  );
  scene.write('sbx', '#!/bin/sh\nexec git upload-pack "$HOME/sandbox"\n');
  chmodSync(scene.at('sbx'), 0o755);
  delete scene.env.NOSLOP_SBX;
  Object.assign(scene.env, {
    NODE_OPTIONS: '--require=../fake.cjs',
    PATH: `${scene.root}${delimiter}${process.env.PATH}`,
  });
  return { scene, lock: () => scene.lock({ from: `${name}/work/fix` }) };
}

test('protected lock wakes the registered sandbox once and fetches after its source remote returns', (t) => {
  const { scene, lock } = registeredScene(t);
  const { status, output } = lock();
  assert.equal(status, 0, output);
  assert.equal(scene.sbxCalls(), 'policy\npolicy\npolicy\npolicy\nls\nexec\nls\n');
});

test('protected lock rejects an unexpected source remote restored on wake', (t) => {
  const { scene, lock } = registeredScene(t, { restoredUrl: '/sandbox/another' });
  assertRefused(lock(), /registered private task/, 2);
  assert.equal(scene.sbxCalls(), 'policy\npolicy\npolicy\npolicy\nls\nexec\nls\n');
});

test('protected lock never wakes a replacement sandbox', (t) => {
  const { scene, lock } = registeredScene(t, { currentId: 'replacement' });
  assertRefused(lock(), /registered private task[\s\S]*has been replaced/, 2);
  assert.equal(scene.sbxCalls(), 'policy\npolicy\npolicy\npolicy\nls\n');
});

test('protected lock refuses a stale agent trial before contacting Docker', (t) => {
  const { scene, lock } = registeredScene(t, { agentTrial: null });
  assertRefused(lock(), /registered private task[\s\S]*not the ones that the setup proved[\s\S]*agent-sandbox/, 2);
  assert.equal(scene.sbxCalls(), '');
});

test('protected lock refuses GitHub access before waking the sandbox', (t) => {
  const { scene, lock } = registeredScene(t, { allowed: true });
  assertRefused(lock(), /registered private task/, 2);
  assert.equal(scene.sbxCalls(), 'policy\n');
});

test('a task that started before main moved can still be locked', (t) => {
  const { scene, lock } = registeredScene(t);
  scene.commit('origin', { 'other.mjs': 'export const other = 1;\n' });
  scene.git('project', ['fetch', '--quiet', 'origin']);
  const { status, output } = lock();
  assert.equal(status, 0, output);
});

test('a task whose start is not part of main is refused before its sandbox wakes', (t) => {
  const { scene, lock } = registeredScene(t);
  const tree = scene.git('project', ['rev-parse', 'origin/main^{tree}']);
  const other = scene.git('project', ['commit-tree', tree, '-m', 'Another history']);
  scene.git('project', ['update-ref', 'refs/remotes/origin/main', other]);
  assertRefused(lock(), /registered private task/, 2);
  assert.doesNotMatch(scene.sbxCalls(), /exec/);
});
