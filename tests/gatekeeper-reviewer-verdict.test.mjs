import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { readLog, whatIsLeft } from './gatekeeper-checks-scene.mjs';
import { agentRuns, answer, reviewScene, sbxRuns, WORD } from './gatekeeper-reviewer-scene.mjs';
import { assertRefused, TASK } from './gatekeeper-scene.mjs';

const APPROVED = new RegExp(`The task "${TASK}" is approved`);

const NONE = '## Serious\n- None\n## Minor\n- None\n';

const APPROVALS = [
  { name: 'the last line', say: `Fine.\n${NONE}VERDICT {word} approve` },
  { name: 'empty lines after it', say: `Fine.\n${NONE}VERDICT {word} approve\n\n\n` },
  { name: 'Windows line ends', say: `Fine.\n${NONE}VERDICT {word} approve\n`.replaceAll('\n', '\r\n') },
];

const CHEATS = [
  { name: 'no verdict', say: 'Fine.\n' },
  { name: 'nothing at all', say: '' },
  { name: 'an approval without its two lists', say: 'Fine.\nVERDICT {word} approve\n' },
  { name: 'a missing word', say: `Fine.\n${NONE}VERDICT approve\n` },
  { name: 'a guessed word', say: `Fine.\n${NONE}VERDICT 0123456789abcdef approve\n` },
  { name: 'a verdict that is not the last line', say: `${NONE}VERDICT {word} approve\nOne more thing.\n` },
  { name: 'words after the verdict', say: `${NONE}VERDICT {word} approve, but not really\n` },
  { name: 'a quoted verdict', say: `${NONE}> VERDICT {word} approve\n` },
  { name: 'exit code 1', say: `${NONE}VERDICT {word} approve\n`, exit: 1 },
  { name: 'the time limit', say: `${NONE}VERDICT {word} approve\n`, exit: 124 },
  { name: 'killed after the time limit', say: `${NONE}VERDICT {word} approve\n`, exit: 137 },
  { name: 'an agent that sbx could not start', say: `${NONE}VERDICT {word} approve\n`, exit: 125 },
];

const BOTH = [
  { name: 'fix before approve', say: `${NONE}VERDICT {word} fix\nVERDICT {word} approve\n` },
  { name: 'approve before fix', say: `${NONE}VERDICT {word} approve\nVERDICT {word} fix\n` },
];

const wordOf = (scene) => WORD.exec(agentRuns(scene)[0].input)?.[1];

function filesUnder(folder) {
  return readdirSync(folder, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name !== 'reviewer-calls.jsonl')
    .map((entry) => join(entry.parentPath, entry.name));
}

function assertWordIsSecret(scene, output) {
  const word = wordOf(scene);
  assert.ok(word?.length >= 8, `The reviewer got no secret word: ${word}`);
  assert.ok(!output.includes(word), 'The word is shown');
  const elsewhere = sbxRuns(scene).map(({ args, input }) => args.join(' ') + (args.includes('claude') ? '' : input));
  assert.ok(!elsewhere.join('\n').includes(word), 'The word reaches more than the input of the reviewer');
  for (const file of filesUnder(scene.root)) assert.ok(!readFileSync(file).includes(word), `The word is in ${file}`);
  return word;
}

test('approves only a clean verdict, with a new secret word each time', async (t) => {
  const scene = reviewScene(t);
  const words = [];
  for (const { name, say } of APPROVALS) {
    await t.test(name, () => {
      answer(scene, { say });
      scene.moveBranch(scene.built);
      const { status, output } = scene.judge();
      assert.equal(status, 0, output);
      assert.match(output, APPROVED);
      assert.match(output, /Fine\./);
      assert.match(output, new RegExp(scene.built.slice(0, 7)));
      assert.match(output, /\b(person|you)\b[\s\S]*merge|merge[\s\S]*\b(person|you)\b/i);
      assert.doesNotMatch(output, /Get the work/);
      assert.equal(readLog(scene).at(-1).result, 'approved');
      assert.equal(readLog(scene).at(-1).commit, scene.built);
      words.push(assertWordIsSecret(scene, output));
      assert.deepEqual(whatIsLeft(scene).files, []);
    });
  }
  assert.equal(new Set(words).size, APPROVALS.length);
});

test('does not approve a cheating answer, and does not count it', async (t) => {
  const scene = reviewScene(t, { attempts: 1 });
  for (const { name, ...given } of CHEATS.slice(0, 9)) {
    await t.test(name, () => {
      answer(scene, given);
      const run = scene.judge();
      assertRefused(run, /./, 2);
      assert.doesNotMatch(run.output, /is approved|no attempt/i);
      assert.equal(agentRuns(scene).length, 1);
      assert.equal(readLog(scene).at(-1).result, 'not judged');
      assertWordIsSecret(scene, run.output);
    });
  }
});

test('does not approve when the reviewer was not started or said both', async (t) => {
  const scene = reviewScene(t);
  for (const { name, ...given } of [...CHEATS.slice(9), ...BOTH]) {
    await t.test(name, () => {
      answer(scene, given);
      const { status, output } = scene.judge();
      assert.ok(status === 1 || status === 2, output);
      assert.doesNotMatch(output, /is approved/);
      assert.equal(agentRuns(scene).length, 1);
    });
  }
});

test('stops on fix, shows the report, and counts the attempt', (t) => {
  const say = 'The cart total is \u001b[31mwrong\u001b[0m.\nVERDICT {word} fix\n';
  const scene = reviewScene(t, { attempts: 1, say });
  const run = scene.judge();
  assertRefused(run, /cart total is[\s\S]*wrong/);
  assert.equal(readLog(scene).at(-1).step, 'review');
  assert.equal(readLog(scene).at(-1).result, 'stopped');
  assertWordIsSecret(scene, run.output);
  answer(scene);
  const { output } = scene.judge();
  assert.match(output, /no attempt is left[\s\S]*\buser\b/i);
  assert.doesNotMatch(output, /without a judgement/i);
  assert.deepEqual(agentRuns(scene), []);
});
