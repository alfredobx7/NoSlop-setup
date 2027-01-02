import assert from 'node:assert/strict';
import test from 'node:test';
import { readLog } from './gatekeeper-checks-scene.mjs';
import {
  agentRuns,
  askedIn,
  folderOf,
  NO_TOKENS,
  RESERVE,
  REVIEWER,
  reserveScene,
} from './gatekeeper-reviewer-scene.mjs';
import { assertRefused } from './gatekeeper-scene.mjs';

const FIX = 'The total is wrong.\nVERDICT {word} fix\n';

test('the reserve reviews the commit when the reviewer has no tokens left', (t) => {
  const scene = reserveScene(t, NO_TOKENS, { reserve: { limit: 1, model: 'reserve-model' } });
  const { status, output } = scene.judge();
  assert.equal(status, 0, output);
  assert.match(output, /is approved/);
  assert.match(output, new RegExp(`${REVIEWER}[\\s\\S]*no answer[\\s\\S]*${RESERVE}`));
  assert.match(output, new RegExp(`Nothing is wrong[\\s\\S]*reserve "${RESERVE}" reviews`));
  assert.match(readLog(scene).at(-1).reason, new RegExp(RESERVE));
  const [first, second] = agentRuns(scene);
  assert.deepEqual(askedIn(scene), [REVIEWER, RESERVE]);
  assert.match(second.args.join(' '), /--max-budget-usd 1 --model reserve-model/);
  assert.match(second.args.join(' '), /--tools Read,Grep,Glob/);
  assert.notEqual(folderOf(first), folderOf(second));
  assert.notEqual(first.input, second.input);
});

for (const [name, first] of [
  ['time limit', { say: '', exit: 124 }],
  ['sbx that could not start it', { say: '', exit: 125 }],
]) {
  test(`the reserve takes over after a ${name}`, (t) => {
    const scene = reserveScene(t, first);
    assert.equal(scene.judge().status, 0);
    assert.deepEqual(askedIn(scene), [REVIEWER, RESERVE]);
  });
}

const MORE_WORDS = 'More about this.\n'.repeat(33);
const BROKEN = { say: `The password is written in the log.\n${MORE_WORDS}`, exit: 1 };
const SECOND_FINDING = `The name is odd.\n${MORE_WORDS}`;

for (const [name, second, code] of [
  ['approves', { say: `${SECOND_FINDING}## Serious\n- None\n## Minor\n- None\nVERDICT {word} approve\n` }, 0],
  ['stops the commit', { say: `${SECOND_FINDING}VERDICT {word} fix\n` }, 1],
  ['approves without its two lists', { say: `${SECOND_FINDING}VERDICT {word} approve\n` }, 2],
  ['breaks too', { say: SECOND_FINDING, exit: 1 }, 2],
]) {
  test(`two long reports are both shown to the end when the reserve ${name}`, (t) => {
    const scene = reserveScene(t, BROKEN, { second });
    const { status, output } = scene.judge();
    assert.equal(status, code, output);
    assert.match(output, /password is written in the log/);
    assert.match(output, /name is odd/);
  });
}

test('the reserve can stop the commit', (t) => {
  const scene = reserveScene(t, NO_TOKENS, { second: { say: FIX } });
  assertRefused(scene.judge(), /total is wrong/);
  assert.deepEqual(askedIn(scene), [REVIEWER, RESERVE]);
  assert.equal(readLog(scene).at(-1).result, 'stopped');
});

test('nothing is approved when the reserve gives no answer either', (t) => {
  const scene = reserveScene(t, NO_TOKENS, { second: NO_TOKENS });
  assertRefused(scene.judge(), /the reserve "reserve-box" gave no judgement/, 2);
  assert.deepEqual(askedIn(scene), [REVIEWER, RESERVE]);
  assert.equal(readLog(scene).at(-1).result, 'not judged');
});

test('the sandbox that made the code is never the reserve', (t) => {
  const scene = reserveScene(t, NO_TOKENS, { reserve: { sandbox: 'BOX' } });
  assertRefused(scene.judge(), /nobody reviews their own work[\s\S]*"reserve"/, 2);
  assert.deepEqual(askedIn(scene), []);
});
