import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import test from 'node:test';
import { Repository } from '../checks/git.mjs';
import { addToQueue } from '../skills/noslop-setup/scripts/builds/queue.mjs';
import { saveBuild } from '../skills/noslop-setup/scripts/builds/records.mjs';
import { answerTo } from '../skills/noslop-setup/scripts/builds/tools.mjs';
import { claimTurn, whoseTurn } from '../skills/noslop-setup/scripts/builds/turn.mjs';
import { createProject } from './temporary-project.mjs';

const ANSWERS = {
  merged: { says: 'MERGED  It is in main.', code: 0 },
  closed: { says: 'CLOSED  The branch is gone.', code: 0 },
  works: { says: 'READY  It works.', code: 0 },
  broken: { says: 'The checks are red.', code: 1 },
  unclear: { says: 'The checks could not judge.', code: 2 },
  silent: { says: 'Nothing known.', code: 0 },
};
const NEXT = { name: 'next', task: 'Next', approval: 'Yes', agent: 'claude' };
const FAKE = `const { says, code } = ${JSON.stringify(ANSWERS)}[process.argv[2]];
console.log(says);
process.exitCode = code;
`;

function scene(t, { names = Object.keys(ANSWERS), script = FAKE } = {}) {
  const project = createProject(t);
  if (script) project.write('checks/gatekeeper/recheck.mjs', script);
  const repository = new Repository(project.folder);
  for (const [ended, name] of names.entries()) saveBuild(repository, { name, task: name, state: 'done', ended });
  const events = [];
  const tasks = new EventEmitter();
  let work = () => undefined;
  const duringWork = (given) => {
    work = given;
  };
  const openPrograms = async () => {
    work();
    events.push('open');
    return async () => {
      events.push('closed');
      return 'docker is still on.';
    };
  };
  const start = async (name) => {
    events.push(name);
    tasks.emit('started');
  };
  const context = { repository, agents: ['claude'], run: start, start, openPrograms };
  const status = async (given) => {
    const request = { method: 'tools/call', params: { name: 'status', arguments: given } };
    const { content, isError } = await answerTo(request, context);
    return { text: content[0].text, isError: Boolean(isError) };
  };
  return { repository, events, tasks, status, duringWork };
}

test('the report says what each finished task is after a merge', async (t) => {
  const { repository, events, status } = scene(t);
  const { text, isError } = await status({ recheck: true });
  assert.equal(isError, false, text);
  const places = [
    /Merged already:/,
    /merged: Finished/,
    /merged or closed:/,
    /closed: Finished/,
    /Works with the newest main/,
    /works: Finished/,
    /Not ready\. Do not merge/,
    /broken: [\s\S]*checks are red/,
    /Could not be checked again/,
    /unclear: [\s\S]*could not judge/,
    /silent: [\s\S]*Nothing known/,
  ].map((words) => text.search(words));
  assert.ok(!places.includes(-1), text);
  assert.deepEqual(
    places,
    [...places].sort((one, other) => one - other),
  );
  assert.match(text, /docker is still on/);
  assert.deepEqual(events, ['open', 'closed']);
  assert.equal(await whoseTurn(repository), null);
});

test('nothing is checked again without the choice', async (t) => {
  const { events, status } = scene(t);
  const { text } = await status({});
  assert.match(text, /Merge those that are still open/);
  assert.deepEqual(events, []);
});

test('no program starts when nothing is finished', async (t) => {
  const { events, status } = scene(t, { names: [] });
  assert.match((await status({ recheck: true })).text, /no task yet/);
  assert.deepEqual(events, []);
});

test('nothing is checked again while a task runs', async (t) => {
  const { repository, events, status } = scene(t);
  t.after(await claimTurn(repository, 'other'));
  const { text, isError } = await status({ recheck: true });
  assert.equal(isError, true);
  assert.match(text, /other is running now/);
  assert.deepEqual(events, []);
});

test('a task that came meanwhile starts afterwards', async (t) => {
  const { repository, events, tasks, status, duringWork } = scene(t, { names: ['works'] });
  duringWork(() => addToQueue(repository, NEXT));
  const started = once(tasks, 'started');
  const { text } = await status({ recheck: true });
  assert.match(text, /next[\s\S]*start by themselves/);
  await started;
  assert.deepEqual(events, ['open', 'closed', 'next']);
});

test('a paused queue stays paused', async (t) => {
  const { repository, events, status } = scene(t, { names: ['works'] });
  addToQueue(repository, NEXT);
  const { text } = await status({ recheck: true });
  assert.match(text, /Nothing is running/);
  assert.deepEqual(events, ['open', 'closed']);
});

test('older checks and a wrong choice are refused', async (t) => {
  const { status } = scene(t, { script: null });
  assert.match((await status({ recheck: true })).text, /older/);
  assert.match((await status({ recheck: 'yes' })).text, /true or false/);
});
