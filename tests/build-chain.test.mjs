import assert from 'node:assert/strict';
import test from 'node:test';
import { runChain } from '../skills/noslop-setup/scripts/builds/chain.mjs';

const NEW = { name: 'sum', task: 'Add a sum', state: 'tests', starts: 1 };

function scene(changes = {}) {
  const calls = [];
  const saved = [];
  const answers = {
    tests: (_build, _save) => ({ state: 'lock' }),
    lock: (_build, _save) => ({ state: 'code' }),
    code: (_build, _save) => ({ state: 'judge' }),
    judge: (_build, _save) => ({ state: 'done', result: 'A link' }),
    ...changes,
  };
  const steps = Object.fromEntries(
    Object.entries(answers).map(([name, answer]) => [
      name,
      async (build, save) => {
        calls.push(name);
        return answer(build, save);
      },
    ]),
  );
  return {
    calls,
    saved,
    run: (build = NEW) => runChain(build, steps, { save: (now) => saved.push(now), mostTries: 3 }),
  };
}

test('a task that waited for the user does not wait any more when it goes on', async () => {
  const { saved, run } = scene();
  await run({ ...NEW, state: 'judge', waitsForUser: true, problem: 'Approve the files' });
  const { state, waitsForUser, problem } = saved.at(-1);
  assert.deepEqual([state, waitsForUser, problem], ['done', undefined, undefined]);
});

test('a task goes from tests to a judged pull request without anybody in between', async () => {
  const { calls, saved, run } = scene();
  const end = await run();
  assert.deepEqual(calls, ['tests', 'lock', 'code', 'judge']);
  assert.equal(end.state, 'done');
  assert.equal(end.result, 'A link');
  assert.deepEqual(saved.at(-1), end);
});

test('a task that was interrupted goes on from the step where it was', async () => {
  const { calls, run } = scene();
  await run({ ...NEW, state: 'code' });
  assert.deepEqual(calls, ['code', 'judge']);
});

test('the reasons of the gatekeeper go to the agent that writes the code', async () => {
  const given = [];
  const { calls, run } = scene({
    code: ({ advice }) => given.push(advice) && { state: 'judge' },
    judge: () => (given.length === 1 ? { again: 'code', advice: 'A bug on line 3' } : { state: 'done' }),
  });
  assert.equal((await run()).state, 'done');
  assert.deepEqual(given, [undefined, 'A bug on line 3']);
  assert.deepEqual(calls, ['tests', 'lock', 'code', 'judge', 'code', 'judge']);
});

test('the task ends after the agreed number of tries', async () => {
  const { calls, run } = scene({ judge: () => ({ again: 'code', advice: 'Still wrong' }) });
  const end = await run();
  assert.equal(end.state, 'stopped');
  assert.equal(end.problem, 'Still wrong');
  assert.equal(calls.filter((name) => name === 'judge').length, 3);
});

test('a step that breaks keeps its place, so that the same task can go on', async () => {
  const { run } = scene({
    lock: () => {
      throw new Error('Docker is off');
    },
  });
  const end = await run();
  assert.equal(end.state, 'lock');
  assert.equal(end.problem, 'Docker is off');
});

test('the sandbox is remembered before the step is finished', async () => {
  const { saved, run } = scene({
    tests: (_build, save) => {
      save({ box: 'noslop-1' });
      throw new Error('The power went out');
    },
  });
  const end = await run();
  assert.equal(saved[0].box, 'noslop-1');
  assert.equal(end.box, 'noslop-1');
});

test('advice that was followed is not given to the next step', async () => {
  const given = [];
  let isWrong = true;
  const { run } = scene({
    lock: () => {
      const answer = isWrong ? { again: 'tests', advice: 'Take src/a.js out' } : { state: 'code' };
      isWrong = false;
      return answer;
    },
    code: ({ advice }) => given.push(advice) && { state: 'judge' },
  });
  await run();
  assert.deepEqual(given, [undefined]);
});

test('refused tests do not use up the tries of the code', async () => {
  const refusals = { lock: 2, judge: 2 };
  const refuse = (name, again, next) => () => {
    refusals[name] -= 1;
    return refusals[name] >= 0 ? { again, advice: 'No' } : next;
  };
  const { run } = scene({
    lock: refuse('lock', 'tests', { state: 'code' }),
    judge: refuse('judge', 'code', { state: 'done', result: 'A link' }),
  });
  assert.equal((await run()).state, 'done');
});

test('tests that are refused too many times stop the task before any code is written', async () => {
  const { run, calls } = scene({ lock: () => ({ again: 'tests', advice: 'No' }) });
  const { state, problem } = await run();
  assert.deepEqual([state, problem], ['stopped', 'No']);
  assert.ok(!calls.includes('code'));
});
