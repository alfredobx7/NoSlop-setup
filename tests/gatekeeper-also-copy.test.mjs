import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import {
  changeSettings,
  GOOD,
  GREEN,
  readLog,
  sceneWithChecks,
  settingsWith,
  whatIsLeft,
} from './gatekeeper-checks-scene.mjs';
import { assertRefused, TASK } from './gatekeeper-scene.mjs';

const FILE = 'ignored/data.txt';
const FOLDER_FILE = 'ignored/folder/more.txt';
const ALSO_COPY = [FILE, 'ignored/folder'];
const CHECK_THAT_WRITES = `import { appendFileSync, rmSync } from 'node:fs';
appendFileSync('${FILE}', 'written by a check');
rmSync('${FOLDER_FILE}');
await import('./real-check.mjs');
`;

const sentToTests = (scene) =>
  readdirSync(scene.at('sent'))
    .map((name) => readFileSync(scene.at('sent', name), 'utf8'))
    .join('');

test('gives the tests the files that the base branch names in "alsoCopy", as copies', (t) => {
  const scene = sceneWithChecks(t);
  scene.commit('origin', { 'checks/check.mjs': CHECK_THAT_WRITES });
  changeSettings(scene, { alsoCopy: ALSO_COPY });
  scene.write(`project/${FILE}`, 'needed by the tests\n');
  scene.write(`project/${FOLDER_FILE}`, 'also needed by the tests\n');
  scene.write('project/checks/settings.json', settingsWith({ alsoCopy: ['ignored/only-named-here.txt'] }));
  scene.build(GOOD);
  const before = whatIsLeft(scene);
  assertRefused(scene.judge(), GREEN, 2);
  const sent = sentToTests(scene);
  assert.match(sent, /needed by the tests\nwritten by a check/);
  assert.equal(readFileSync(scene.at('project', FILE), 'utf8'), 'needed by the tests\n');
  assert.equal(readFileSync(scene.at('project', FOLDER_FILE), 'utf8'), 'also needed by the tests\n');
  assert.deepEqual(whatIsLeft(scene), before);
  assert.deepEqual(readdirSync(scene.at('temporary files')), []);
});

test('judges nothing while an "alsoCopy" file is not in the project folder, and gives the attempt back', (t) => {
  const scene = sceneWithChecks(t, { alsoCopy: [FILE], gatekeeper: { attempts: 1 } });
  scene.build(GOOD);
  const run = scene.judge();
  assertRefused(run, /ignored\/data\.txt/, 2);
  assert.doesNotMatch(run.output, GREEN);
  assert.equal(readLog(scene).at(-1).result, 'not judged');
  assert.equal(existsSync(scene.memory('attempts', TASK, '1.json')), false);
  scene.write(`project/${FILE}`, 'needed by the tests\n');
  assertRefused(scene.judge(), GREEN, 2);
  assert.match(sentToTests(scene), /needed by the tests/);
});
