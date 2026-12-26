import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  BROKEN,
  CHEAT,
  changeSettings,
  dockerCalls,
  GOOD,
  GREEN,
  readLog,
  sceneWithChecks,
  sceneWithSettings,
  turnDockerOff,
  turnDockerOn,
} from './gatekeeper-checks-scene.mjs';
import { assertRefused, lockedScene, TASK } from './gatekeeper-scene.mjs';

const JUDGE = fileURLToPath(
  new URL('../skills/noslop-setup/templates/shared/checks/gatekeeper/judge.mjs', import.meta.url),
);
const NO_ATTEMPTS_LEFT = /attempt[\s\S]*\buser\b/i;
const STOPPED = 1;
const TOGETHER = 6;
const MOST_ATTEMPTS = 10;

function assertNoAttemptLeft(scene) {
  scene.write('calls.jsonl', null);
  const { status, output } = scene.judge();
  assert.ok(status === 1 || status === 2, output);
  assert.match(output, NO_ATTEMPTS_LEFT);
  assert.doesNotMatch(output, /locked tests/);
  assert.equal(scene.sbxCalls(), '');
}

const LIMITS = [
  { name: 'three without a setting', attempts: 3 },
  { name: 'one', attempts: 1, settings: { gatekeeper: { attempts: 1 } } },
  { name: 'ten', attempts: 10, settings: { gatekeeper: { attempts: 10 } } },
];

for (const { name, attempts, settings } of LIMITS) {
  test(`judges the same commit as often as the settings on main say: ${name}`, (t) => {
    const scene = settings ? sceneWithSettings(t, settings) : lockedScene(t);
    scene.build(CHEAT);
    for (let attempt = 1; attempt <= attempts; attempt += 1) assertRefused(scene.judge(), /locked tests/);
    assertNoAttemptLeft(scene);
    assertNoAttemptLeft(scene);
  });
}

test('follows a new number on main, and counts each task alone', (t) => {
  const scene = sceneWithSettings(t, { gatekeeper: { attempts: 1 } });
  scene.build();
  assert.equal(scene.lock({ task: 'fix-2' }).status, 0);
  scene.build(CHEAT);
  assertRefused(scene.judge(), /locked tests/);
  assertNoAttemptLeft(scene);
  assertRefused(scene.start('judge.mjs', ['fix-2']), /locked tests/);
  changeSettings(scene, { gatekeeper: { attempts: 2 } });
  assertRefused(scene.judge(), /exactly one commit/);
  assertNoAttemptLeft(scene);
});

test('refuses a number of attempts that is not a whole number from 1 to 10', (t) => {
  const scene = sceneWithSettings(t);
  for (const attempts of [0, -1, 11, 2.5, '3', true, [3]]) {
    changeSettings(scene, { gatekeeper: { attempts } });
    scene.build(CHEAT);
    const run = scene.judge();
    assertRefused(run, /"?attempts"?[\s\S]*1 to 10/, 2);
    assert.match(run.output, /checks\/settings\.json/);
  }
});

test('gives the attempt back when nothing was judged, also after green checks', (t) => {
  const scene = sceneWithChecks(t, { gatekeeper: { attempts: 2 } });
  const good = scene.build(GOOD);
  const broken = scene.build(BROKEN);
  const judge = (commit, words, status) => {
    scene.moveBranch(commit);
    assertRefused(scene.judge(), words, status);
  };
  for (let run = 1; run <= 3; run += 1) judge(good, GREEN, 2);
  judge(broken, /the test broke/, 1);
  turnDockerOff(scene);
  for (let run = 1; run <= 3; run += 1) judge(good, /docker is not running/, 2);
  turnDockerOn(scene);
  judge(good, GREEN, 2);
  judge(broken, /the test broke/, 1);
  const callsBefore = dockerCalls(scene);
  scene.moveBranch(good);
  assertNoAttemptLeft(scene);
  assert.equal(dockerCalls(scene), callsBefore);
  const counted = readLog(scene).filter(({ step, result }) => step === 'checks' && result === 'stopped');
  assert.deepEqual(
    counted.map(({ attempt }) => attempt),
    [1, 2],
  );
});

test('runs at the same time never share an attempt', async (t) => {
  const scene = sceneWithSettings(t, { gatekeeper: { attempts: MOST_ATTEMPTS } });
  scene.build(CHEAT);
  const startOne = async () => {
    const child = spawn(process.execPath, [JUDGE, TASK], { cwd: scene.at('project'), env: scene.env, stdio: 'ignore' });
    const [status] = await once(child, 'close');
    return status;
  };
  const statuses = await Promise.all(Array.from({ length: TOGETHER }, startOne));
  assert.ok(
    statuses.every((status) => status === 1 || status === 2),
    String(statuses),
  );
  const counted = statuses.filter((status) => status === STOPPED).length;
  assert.equal(readLog(scene).length, TOGETHER);
  for (let left = MOST_ATTEMPTS - counted; left > 0; left -= 1) assertRefused(scene.judge(), /locked tests/);
  assertNoAttemptLeft(scene);
  const judged = readLog(scene).filter(({ step, result }) => step === 'locked tests' && result === 'stopped');
  assert.equal(judged.length, MOST_ATTEMPTS);
  assert.equal(new Set(judged.map(({ attempt }) => attempt)).size, MOST_ATTEMPTS);
});
