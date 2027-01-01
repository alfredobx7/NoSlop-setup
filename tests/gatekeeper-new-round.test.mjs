import assert from 'node:assert/strict';
import { mkdirSync, renameSync, rmSync } from 'node:fs';
import test from 'node:test';
import {
  CHEAT,
  changeSettings,
  GOOD,
  readLog,
  sceneWithChecks,
  sceneWithSettings,
  turnDockerOff,
} from './gatekeeper-checks-scene.mjs';
import { assertRefused, TASK } from './gatekeeper-scene.mjs';

const REFUSED = /locked tests/;
const NO_ATTEMPT = /no attempt is left/;
const MOST_RUNS_WITHOUT_JUDGEMENT = 10;

const rounds = (scene) => readLog(scene).filter(({ result }) => result === 'new round').length;

function askForRound(scene, expected = 0) {
  const { status, output } = scene.start('new-round.mjs', [TASK]);
  assert.equal(status, expected, output);
  return output;
}

function sceneWithCheat(t, attempts) {
  const scene = sceneWithSettings(t, { gatekeeper: { attempts } });
  scene.build(CHEAT);
  return scene;
}

test('asking for a round between judgements never gives more attempts', (t) => {
  const scene = sceneWithCheat(t, 3);
  for (const round of [0, 1]) {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      assert.match(askForRound(scene), /attempts left/);
      assertRefused(scene.judge(), REFUSED);
    }
    assertRefused(scene.judge(), NO_ATTEMPT);
    assert.equal(rounds(scene), round);
    assert.match(askForRound(scene), /new round/);
    assert.equal(rounds(scene), round + 1);
  }
});

test('a round that cannot be written to the log is not given', (t) => {
  const scene = sceneWithCheat(t, 1);
  assertRefused(scene.judge(), REFUSED);
  const log = scene.memory('log.jsonl');
  renameSync(log, `${log}.kept`);
  mkdirSync(log);
  assert.match(askForRound(scene, 2), /log\.jsonl/);
  rmSync(log, { recursive: true });
  renameSync(`${log}.kept`, log);
  assertRefused(scene.judge(), NO_ATTEMPT);
  assert.equal(rounds(scene), 0);
  askForRound(scene);
  assert.equal(rounds(scene), 1);
  assertRefused(scene.judge(), REFUSED);
  assertRefused(scene.judge(), NO_ATTEMPT);
});

test('a lower number on main also uses up the round', (t) => {
  const scene = sceneWithCheat(t, 2);
  assertRefused(scene.judge(), REFUSED);
  changeSettings(scene, { gatekeeper: { attempts: 1 } });
  assertRefused(scene.judge(), NO_ATTEMPT);
  assert.match(askForRound(scene), /new round/);
});

test('a task that stopped after ten runs without a judgement can get a round', (t) => {
  const scene = sceneWithChecks(t);
  scene.build(GOOD);
  turnDockerOff(scene);
  const judgeWithoutDocker = () => assertRefused(scene.judge(), /docker is not running/, 2);
  for (let run = 1; run < MOST_RUNS_WITHOUT_JUDGEMENT; run += 1) judgeWithoutDocker();
  assert.match(askForRound(scene), /attempts left/);
  judgeWithoutDocker();
  assertRefused(scene.judge(), /without a judgement/);
  assert.match(askForRound(scene), /new round/);
  judgeWithoutDocker();
});
