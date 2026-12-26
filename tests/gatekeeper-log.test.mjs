import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import {
  BROKEN,
  CHEAT,
  GOOD,
  GREEN,
  readLog,
  sceneWithChecks,
  sceneWithSettings,
  turnDockerOff,
} from './gatekeeper-checks-scene.mjs';
import { assertRefused, TASK } from './gatekeeper-scene.mjs';

const STEPS = ['attempt', 'fetch', 'shape', 'locked tests', 'guarded files', 'checks'];
const FIELDS = ['task', 'attempt', 'commit', 'started', 'ended', 'result', 'step', 'reason', 'seconds'];
const CONTROL_CHARACTER = /[\p{Cc}\p{Cf}]/u;
const upTo = (step) => STEPS.slice(0, STEPS.indexOf(step) + 1);

const RUNS = [
  { name: 'red checks', files: BROKEN, result: 'stopped', step: 'checks', reason: /check/ },
  { name: 'a changed test', files: CHEAT, result: 'stopped', step: 'locked tests', reason: /locked tests/ },
  { name: 'a guarded file', files: { 'AGENTS.md': 'x\n' }, result: 'stopped', step: 'guarded files', reason: /person/ },
  { name: 'docker off', files: GOOD, prepare: turnDockerOff, result: 'not judged', step: 'checks', reason: /./ },
];

function assertLine(line, { result, reason }) {
  assert.deepEqual(Object.keys(line).sort(), [...FIELDS].sort());
  assert.equal(line.task, TASK);
  assert.equal(line.result, result);
  assert.match(line.reason, reason);
  assert.doesNotMatch(line.reason, CONTROL_CHARACTER);
  for (const time of [line.started, line.ended]) assert.equal(new Date(time).toISOString(), time);
  assert.ok(line.started <= line.ended);
  for (const seconds of Object.values(line.seconds)) assert.ok(Number.isFinite(seconds) && seconds >= 0);
}

test('writes one whole line for each run, with the step that stopped it', (t) => {
  const scene = sceneWithChecks(t);
  for (const [index, { name, files, prepare, ...expected }] of RUNS.entries()) {
    const commit = scene.build(files);
    prepare?.(scene);
    scene.judge();
    const lines = readLog(scene);
    assert.equal(lines.length, index + 1, name);
    const line = lines[index];
    assertLine(line, expected);
    assert.deepEqual([line.attempt, line.commit, line.step], [1, commit, expected.step], name);
    assert.deepEqual(Object.keys(line.seconds).sort(), upTo(expected.step).sort(), name);
  }
});

test('writes that green checks are not an approval', (t) => {
  const scene = sceneWithChecks(t);
  const commit = scene.build(GOOD);
  assertRefused(scene.judge(), GREEN, 2);
  const [line, ...others] = readLog(scene);
  assert.equal(others.length, 0);
  assertLine(line, { result: 'not judged', reason: GREEN });
  assert.equal(line.commit, commit);
  for (const step of STEPS) assert.ok(Object.hasOwn(line.seconds, step), step);
});

test('writes a line for a run that is refused before anything is fetched', (t) => {
  const scene = sceneWithSettings(t, { gatekeeper: { attempts: 1 } });
  scene.build(CHEAT);
  scene.judge();
  const refused = scene.judge();
  scene.judge({}, '--publish');
  scene.start('judge.mjs', ['Fix\u001b[2J\nAPI_TOKEN=hunter2']);
  const [, noAttempt, publish, wrongName, ...others] = readLog(scene);
  assert.equal(others.length, 0);
  assertLine(noAttempt, { result: refused.status === 1 ? 'stopped' : 'not judged', reason: /user/ });
  assert.equal(noAttempt.step, 'attempt');
  assertLine(publish, { result: 'not judged', reason: /cannot publish yet/ });
  assert.equal(wrongName.result, 'not judged');
  const everyWord = JSON.stringify(wrongName);
  assert.doesNotMatch(everyWord, /hunter2|\\u001b|\\n/);
});

test('writes no control characters and no passwords', (t) => {
  const scene = sceneWithChecks(t);
  scene.buildRawEntry('a\u001b[2J\u202e\nAPI_TOKEN=hunter2');
  assertRefused(scene.judge(), /dangerous path/);
  scene.build(BROKEN);
  assertRefused(scene.judge(), /the test broke/);
  const text = readFileSync(scene.memory('log.jsonl'), 'utf8');
  assert.doesNotMatch(text, /hunter2/);
  const lines = readLog(scene);
  assert.equal(lines.length, 2);
  for (const { reason } of lines) assert.doesNotMatch(reason, CONTROL_CHARACTER);
});

test('could not judge when the log cannot be written', (t) => {
  const scene = sceneWithChecks(t);
  mkdirSync(scene.memory('log.jsonl'), { recursive: true });
  for (const files of [CHEAT, BROKEN, GOOD]) {
    scene.build(files);
    assertRefused(scene.judge(), /log\.jsonl/, 2);
  }
});
