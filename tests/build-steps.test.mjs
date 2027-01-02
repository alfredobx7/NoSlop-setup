import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { stepsFor } from '../skills/noslop-setup/scripts/builds/steps.mjs';

const BOX = 'noslop-11111111-2222-3333-4444-555555555555';
const BUILD = { name: 'sum', task: 'Add a sum; $(whoami)', agent: 'claude', box: BOX, tries: 1 };

function scene({ answer = {}, tests = ['tests/sum.test.js'], isLocked = false, isPrivate = false } = {}) {
  const calls = [];
  const call = async (script, args, onLine) => {
    const at = args.findIndex((arg) => ['--task', '--asked'].includes(arg));
    calls.push({ script, args, text: at < 0 ? null : readFileSync(args[at + 1], 'utf8') });
    if (script === 'work') onLine(`Private task: ${BOX}. Continue with --resume ${BOX}.`);
    return { exitCode: 0, output: 'Fine', ...answer };
  };
  const steps = stepsFor({
    call,
    isPrivate,
    handOver: async (name) => ({ state: 'done', result: `Handed over ${name}` }),
    updateMain: ({ isNewTask }) => calls.push({ script: 'fetch', isNewTask }),
    comparedBranch: () => 'origin/main',
    isLocked: () => isLocked,
    changedFiles: async () => ({ files: tests, isTest: (file) => /test/.test(file) }),
  });
  return { calls, steps };
}

const workOf = (calls) => calls.find(({ script }) => script === 'work');

test('the first agent gets only the tests to write, in a new sandbox on the newest main', async () => {
  const { calls, steps } = scene();
  const saved = [];
  const end = await steps.tests({ ...BUILD, box: undefined }, (change) => saved.push(change));
  assert.deepEqual(end, { state: 'lock' });
  assert.deepEqual(saved, [{ box: BOX }]);
  assert.deepEqual(
    calls.map(({ script }) => script),
    ['fetch', 'work'],
  );
  const [, { args, text }] = calls;
  assert.ok(!args.includes('--resume'));
  assert.equal(args[args.indexOf('--limit') + 1], '2');
  assert.match(text, /only the tests/i);
  assert.ok(text.includes(BUILD.task) && !args.some((arg) => arg.includes('whoami')));
});

test('Codex gets no money limit, because it has none', async () => {
  const { calls, steps } = scene();
  await steps.code({ ...BUILD, agent: 'codex' }, () => {});
  assert.ok(!workOf(calls).args.includes('--limit'));
});

test('the agent that writes the code goes on in the same sandbox with the advice', async () => {
  const { calls, steps } = scene();
  assert.deepEqual(await steps.code({ ...BUILD, advice: 'A bug on line 3' }, () => {}), { state: 'judge' });
  const { args, text } = workOf(calls);
  assert.equal(args[args.indexOf('--resume') + 1], BOX);
  assert.match(text, /A bug on line 3/);
  assert.match(text, /origin\/main/);
});

test('an agent that stops is a problem and not a finished step', async () => {
  const { steps } = scene({ answer: { exitCode: 1, output: 'The time ran out' } });
  await assert.rejects(
    steps.tests(BUILD, () => {}),
    /The time ran out/,
  );
  await assert.rejects(
    steps.code(BUILD, () => {}),
    /The time ran out/,
  );
});

test('every test that was written is locked', async () => {
  const { calls, steps } = scene({ tests: ['tests/a.test.js', 'tests/b.test.js'] });
  assert.deepEqual(await steps.lock(BUILD), { state: 'code' });
  assert.deepEqual(calls[0].args, [
    'sum',
    '--from',
    `${BOX}/sum`,
    '--tests',
    'tests/a.test.js',
    '--tests',
    'tests/b.test.js',
  ]);
});

test('code among the tests goes back to the agent, and nothing is locked', async () => {
  const { calls, steps } = scene({ tests: ['tests/a.test.js', 'src/a.js'] });
  const { again, advice } = await steps.lock(BUILD);
  assert.equal(again, 'tests');
  assert.match(advice, /src\/a\.js/);
  assert.equal(calls.length, 0);
});

test('a task without any test goes back to the agent', async () => {
  const { steps } = scene({ tests: [] });
  assert.equal((await steps.lock(BUILD)).again, 'tests');
});

test('tests that are locked already are not locked again', async () => {
  const { calls, steps } = scene({ isLocked: true });
  assert.deepEqual(await steps.lock(BUILD), { state: 'code' });
  assert.equal(calls.length, 0);
});

test('an approved task is published, and a private copy hands over its local branch', async () => {
  const open = scene({ answer: { output: 'https://example.test/pull/1' } });
  assert.deepEqual(await open.steps.judge(BUILD), { state: 'done', result: 'https://example.test/pull/1' });
  assert.deepEqual(open.calls[0].args.slice(0, 2), ['sum', '--publish']);
  const closed = scene({ isPrivate: true });
  assert.equal((await closed.steps.judge(BUILD)).state, 'handOver');
  assert.deepEqual(await closed.steps.handOver(BUILD), { state: 'done', result: 'Handed over sum' });
  assert.deepEqual(closed.calls[0].args.slice(0, 2), ['sum', '--local']);
  for (const { args, text } of [...open.calls, ...closed.calls]) {
    assert.equal(args[2], '--asked');
    assert.equal(text, BUILD.task);
  }
});

test('a question to the user is remembered, and is not a no', async () => {
  const { steps } = scene({ answer: { exitCode: 3, output: 'The task waits for the user' } });
  const saved = [];
  await assert.rejects(
    steps.judge(BUILD, (change) => saved.push(change)),
    /waits for the user/,
  );
  assert.deepEqual(saved, [{ waitsForUser: true }]);
});

test('a no goes back to the agent, and no judgement stops the work', async () => {
  const no = scene({ answer: { exitCode: 1, output: 'A bug' } });
  assert.deepEqual(await no.steps.judge(BUILD), { again: 'code', advice: 'A bug' });
  const nothing = scene({ answer: { exitCode: 2, output: 'No answer from the reviewer' } });
  await assert.rejects(nothing.steps.judge(BUILD), /No answer from the reviewer/);
});

test('text from the sandbox cannot give the task another sandbox', async () => {
  const other = BOX.replaceAll('1', '9');
  const call = async (_script, _args, onLine) => {
    onLine(`Private task: ${BOX}. Continue with --resume ${BOX}.`);
    onLine(`Private task: ${other}. Continue with --resume ${other}.`);
    return { exitCode: 1, output: 'The time ran out' };
  };
  const steps = stepsFor({ call, updateMain: () => {}, comparedBranch: () => 'origin/main' });
  for (const [step, box, expected] of [
    ['tests', undefined, [{ box: BOX }]],
    ['code', BOX, []],
  ]) {
    const saved = [];
    await assert.rejects(steps[step]({ ...BUILD, box }, (change) => saved.push(change)));
    assert.deepEqual(saved, expected);
  }
});

test('the agents run only the tests of their change, because the gatekeeper runs all of them', async () => {
  for (const step of ['tests', 'code']) {
    const { calls, steps } = scene();
    await steps[step](BUILD, () => {});
    const { text } = workOf(calls);
    assert.match(text, /do not run the whole test suite/i, step);
    assert.match(text, /gatekeeper runs every test/i, step);
    assert.doesNotMatch(text, /every test of the project/, step);
  }
});

test('the agent knows the limits of the text before it writes it', async () => {
  const { calls, steps } = scene();
  await steps.code(BUILD, () => {});
  assert.match(workOf(calls).text, /at most 200 words, and in English/);
});

test('only the start of a task may move a private copy to a new base', async () => {
  const { calls, steps } = scene({ isPrivate: true });
  await steps.tests({ ...BUILD, box: undefined }, () => {});
  await steps.code(BUILD, () => {});
  const moves = calls.filter(({ script }) => script === 'fetch').map(({ isNewTask }) => isNewTask);
  assert.deepEqual(moves, [true, false]);
});
