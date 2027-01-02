import assert from 'node:assert/strict';
import test from 'node:test';
import { Repository } from '../checks/git.mjs';
import { addToQueue, putFirstInQueue } from '../skills/noslop-setup/scripts/builds/queue.mjs';
import { saveBuild } from '../skills/noslop-setup/scripts/builds/records.mjs';
import { serve } from './environment-dashboard.mjs';
import { createProject } from './temporary-project.mjs';

const PULL_REQUEST = 'https://github.com/someone/project/pull/7';

async function openTasks(t, fill = () => {}) {
  const project = createProject(t);
  fill(new Repository(project.folder));
  const { open } = await serve(t, project);
  return open('/tasks');
}

test('the page shows each task in its part, in the order to merge', async (t) => {
  const { status, text } = await openTasks(t, (repository) => {
    saveBuild(repository, { name: 'second', task: 'B', state: 'done', ended: 2, result: PULL_REQUEST });
    saveBuild(repository, { name: 'first', task: 'A', state: 'done', ended: 1, result: 'Ready.' });
    saveBuild(repository, { name: 'broken', task: 'C', state: 'stopped', problem: 'The reviewer said no.' });
    saveBuild(repository, {
      name: 'asks',
      task: 'G',
      state: 'judge',
      waitsForUser: true,
      problem: 'Read package.json.',
    });
    saveBuild(repository, { name: 'busy', task: 'D', state: 'code' });
    addToQueue(repository, { name: 'next', task: 'E' });
    addToQueue(repository, { name: 'too-late', task: 'F', until: 1 });
  });
  assert.equal(status, 200);
  const places = [
    ...[
      '2 tasks ready, 1 stopped, 1 for you to approve, 0 interrupted',
      '<h2>Ready',
      '>first<',
      '>second<',
      '<h2>Stopped',
      '>broken<',
    ],
    ...['The reviewer said no.', '<h2>Waits for your approval', '>asks<', 'Read package.json.'],
    ...['<h2>Started', 'writes the code', '>busy<', '<h2>Waiting', '>next<'],
    ...['<h2>Not started', '>too-late<'],
  ].map((words) => text.indexOf(words));
  assert.ok(!places.includes(-1), `${places}`);
  assert.deepEqual(
    places,
    [...places].sort((one, other) => one - other),
  );
  assert.match(text, new RegExp(`<a href="${PULL_REQUEST}" rel="noreferrer">`));
});

test('a paused queue shows the task that has to go on, with the reason', async (t) => {
  const { text } = await openTasks(t, (repository) => {
    const paused = {
      name: 'paused',
      task: 'A',
      state: 'judge',
      problem: 'No internet.\nCall build with the name paused.',
    };
    saveBuild(repository, paused);
    addToQueue(repository, { name: 'after', task: 'B' });
    putFirstInQueue(repository, paused);
  });
  const [before, rest] = text.split('<h2>Waiting');
  assert.match(before, /<h2>Interrupted[\s\S]*>paused<[\s\S]*No internet\.\nCall build/);
  assert.match(rest, />after</);
  assert.doesNotMatch(rest, />paused</);
});

test('a long reason, a long task and a strange record are shown', async (t) => {
  const lines = (word, count) => Array.from({ length: count }, (_, index) => `${word} ${index + 1}.`).join('\n');
  const { status, text } = await openTasks(t, (repository) => {
    saveBuild(repository, { name: 'long', task: lines('part', 300), state: 'stopped', problem: lines('finding', 80) });
    saveBuild(repository, {
      name: 'strange',
      task: 7,
      state: 'done',
      problem: { toString: 1 },
      result: { toString: 1 },
    });
  });
  assert.equal(status, 200);
  for (const words of ['part 1.', 'part 300.', 'finding 1.', 'finding 80.', '>strange<'])
    assert.ok(text.includes(words));
});

test('text of a task can neither run on the page nor show a password or another link', async (t) => {
  const { text } = await openTasks(t, (repository) =>
    saveBuild(repository, {
      name: 'bad',
      task: '<script>alert(1)</script>',
      state: 'done',
      result: 'API_TOKEN=hunter2 https://evil.test/pull/7 javascript:alert(1)',
    }),
  );
  assert.match(text, /&lt;script&gt;alert\(1\)/);
  assert.doesNotMatch(text, /<script>alert|hunter2|href="(https:\/\/evil|javascript)/);
});

test('a project without tasks says what to do', async (t) => {
  const { status, text } = await openTasks(t);
  assert.equal(status, 200);
  assert.match(text, /There is no task yet/);
  assert.match(text, /href="\/tasks" aria-current="page"/);
  assert.match(text, /href="\/environment"/);
});
