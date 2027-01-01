import assert from 'node:assert/strict';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CHEAT, readLog, sceneWithSettings } from './gatekeeper-checks-scene.mjs';
import { assertRefused, TASK } from './gatekeeper-scene.mjs';

const JUDGE = fileURLToPath(
  new URL('../skills/noslop-setup/templates/shared/checks/gatekeeper/judge.mjs', import.meta.url),
);
const REFUSED = /locked tests/;
const NO_ATTEMPT = /no attempt is left/;
const KILL = "process.kill(process.pid, 'SIGKILL');";

const whileTheLogIsWritten = (code) => `import childProcess from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { basename } from 'node:path';
if (basename(process.argv[1] ?? '') === 'new-round.mjs') {
  const append = fs.appendFileSync;
  fs.appendFileSync = (path, line) => {
    ${code}
  };
  syncBuiltinESMExports();
}
`;

const judgeNow = (scene) => `const judge = childProcess.spawnSync(
      process.execPath,
      [${JSON.stringify(JUDGE)}, ${JSON.stringify(TASK)}],
      { encoding: 'utf8' },
    );
    fs.writeFileSync(${JSON.stringify(scene.at('judged.json'))}, JSON.stringify({
      status: judge.status,
      output: judge.stdout + judge.stderr,
    }));`;

const rounds = (scene) => readLog(scene).filter(({ result }) => result === 'new round').length;
const askForRound = (scene, options) => scene.start('new-round.mjs', [TASK], options);

function askWhile(scene, code) {
  scene.write('while.mjs', whileTheLogIsWritten(code));
  return askForRound(scene, { env: { NODE_OPTIONS: `--import=${pathToFileURL(scene.at('while.mjs')).href}` } });
}

function usedUpScene(t) {
  const scene = sceneWithSettings(t, { gatekeeper: { attempts: 1 } });
  scene.build(CHEAT);
  assertRefused(scene.judge(), REFUSED);
  assertRefused(scene.judge(), NO_ATTEMPT);
  return scene;
}

function assertOneRoundIsLeft(scene) {
  assert.equal(rounds(scene), 1);
  assertRefused(scene.judge(), REFUSED);
  assertRefused(scene.judge(), NO_ATTEMPT);
}

test('an interruption before the log is written gives no round', (t) => {
  const scene = usedUpScene(t);
  assert.notEqual(askWhile(scene, KILL).status, 0);
  assert.equal(rounds(scene), 0);
  assertRefused(scene.judge(), NO_ATTEMPT);
  assert.equal(askForRound(scene).status, 0);
  assertOneRoundIsLeft(scene);
});

test('an interruption after the log is written gives the round only once', (t) => {
  const scene = usedUpScene(t);
  assert.notEqual(askWhile(scene, `append(path, line); ${KILL}`).status, 0);
  const again = askForRound(scene);
  assert.equal(again.status, 0, again.output);
  assert.match(again.output, /attempts left/);
  assertOneRoundIsLeft(scene);
});

test('a judgement at the same time gets no attempt of a round that is not in the log', (t) => {
  const scene = usedUpScene(t);
  const failed = askWhile(scene, `${judgeNow(scene)} throw new Error('the disk is full');`);
  assertRefused(failed, /the disk is full/, 2);
  assert.ok(existsSync(scene.at('judged.json')), 'No judgement ran at the same time');
  assertRefused(JSON.parse(readFileSync(scene.at('judged.json'), 'utf8')), NO_ATTEMPT);
  assert.equal(rounds(scene), 0);
  assertRefused(scene.judge(), NO_ATTEMPT);
  assert.equal(askForRound(scene).status, 0);
  assertOneRoundIsLeft(scene);
});

test('a line that was cut off gives no round and does not hide the next one', (t) => {
  const scene = usedUpScene(t);
  appendFileSync(scene.memory('log.jsonl'), `{"task":"${TASK}","result":"new round","round":2`);
  assertRefused(askForRound(scene), /no whole line/, 2);
  assertRefused(scene.judge(), NO_ATTEMPT);
  assert.equal(askForRound(scene).status, 0);
  assertRefused(scene.judge(), REFUSED);
  assertRefused(scene.judge(), NO_ATTEMPT);
});
