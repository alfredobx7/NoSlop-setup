import assert from 'node:assert/strict';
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
