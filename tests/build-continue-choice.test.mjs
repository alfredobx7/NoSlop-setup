import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Repository } from '../checks/git.mjs';
import { readBuild, saveBuild } from '../skills/noslop-setup/scripts/builds/records.mjs';
import { answerTo } from '../skills/noslop-setup/scripts/builds/tools.mjs';
import { createProject } from './temporary-project.mjs';

const REFERENCES = new URL('../skills/noslop-setup/references/', import.meta.url);
const SETTINGS = { base: 'origin/main', tools: ['biome'], tests: { all: 'node --test', file: ['node', '--test'] } };
const TASK = { name: 'sum', task: 'Add a sum', agent: 'claude', box: 'box', starts: 3 };
const STOPPED = { ...TASK, state: 'stopped', refused: { code: 3 }, problem: 'A bug on line 3' };

function scene(t, record) {
  const project = createProject(t);
  project.write('checks/settings.json', JSON.stringify(SETTINGS));
  const repository = new Repository(project.folder);
  if (record) saveBuild(repository, record);
  const started = [];
  const context = { repository, agents: ['claude', 'codex'], run: async (name) => started.push(name) };
  const ask = async (method, params) => JSON.parse(JSON.stringify(await answerTo({ method, params }, context)));
  const call = async (name, given) => {
    const { content, isError } = await ask('tools/call', { name, arguments: given });
    return { text: content[0].text, isError: Boolean(isError) };
  };
  return { started, ask, call, saved: (name = 'sum') => readBuild(repository, name) };
}

test('build has an optional choice to continue, only for when the user asked for it', async (t) => {
  const { tools } = await scene(t).ask('tools/list');
  assert.deepEqual(
    tools.map(({ name }) => name),
    ['build', 'queue', 'cancel', 'terminal', 'rules', 'hand_in', 'packages', 'status'],
  );
  const { properties, required } = tools[0].inputSchema;
  assert.equal(properties.continue?.type, 'boolean');
  assert.match(properties.continue.description, /\buser\b/i);
  assert.match(properties.continue.description, /\bstopped\b/i);
  assert.deepEqual(required, ['name']);
});

test('the report of a stopped task says how to go on, and starts nothing', async (t) => {
  const { started, call, saved } = scene(t, STOPPED);
  for (const { text } of [await call('build', { name: 'sum' }), await call('status', {})]) {
    for (const words of [/A bug on line 3/, /\buser\b/i, /same name/i, /continue: true/]) assert.match(text, words);
  }
  assert.deepEqual(started, []);
  assert.deepEqual(saved(), STOPPED);
});

const NOT_STOPPED = [
  { name: 'done', record: { ...TASK, state: 'done', result: 'A link' }, why: /finished|done/i },
  { name: 'still in the code', record: { ...TASK, state: 'code' }, why: /\bstopped\b/i },
  { name: 'still in the review', record: { ...TASK, state: 'judge' }, why: /\bstopped\b/i },
];

for (const { name, record, why } of NOT_STOPPED) {
  test(`a task that is ${name} cannot be continued, and the answer says why`, async (t) => {
    const { started, call, saved } = scene(t, record);
    assert.match((await call('build', { name: 'sum', continue: true })).text, why);
    assert.deepEqual(started, []);
    assert.deepEqual(saved(), record);
  });
}

test('an unknown task cannot be continued, with or without a task text', async (t) => {
  const { started, call, saved } = scene(t);
  for (const more of [{}, { task: 'Add a sum' }]) {
    const { text, isError } = await call('build', { name: 'sum', continue: true, ...more });
    assert.equal(isError, true);
    assert.match(text, /\bsum\b|no task|unknown/i);
    assert.doesNotMatch(text, /Say what to build/);
  }
  assert.deepEqual(started, []);
  assert.equal(saved(), null);
});

const REFUSED = [
  { name: 'another task text', more: { continue: true, task: 'Something else' }, why: /another task|task text/i },
  { name: 'another agent', more: { continue: true, agent: 'codex' }, why: /claude/ },
  { name: 'a text instead of true', more: { continue: 'true' }, why: /continue/ },
];

for (const { name, more, why } of REFUSED) {
  test(`a stopped task is not continued with ${name}`, async (t) => {
    const { started, call, saved } = scene(t, STOPPED);
    const { text, isError } = await call('build', { name: 'sum', ...more });
    assert.equal(isError, true, text);
    assert.match(text, why);
    assert.deepEqual(started, []);
    assert.deepEqual(saved(), STOPPED);
  });
}

for (const guide of ['protected-launcher.md', 'gatekeeper.md']) {
  test(`${guide} tells how a stopped task goes on`, () => {
    const text = readFileSync(new URL(guide, REFERENCES), 'utf8');
    for (const words of [/continue: true/, /\bstopped\b|\bstops\b/i, /new round/i]) assert.match(text, words);
  });
}
