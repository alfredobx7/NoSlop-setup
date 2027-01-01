import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { bothPlaces, FILE, setupIn, WORDS, GIT_HOOKS } from './both-places.mjs';

test('new answers in the project reach a copy that has not gone further', (t) => {
  const { copy, flow, answer, consent } = bothPlaces(t);
  answer('confirm', 'stack', 'choices');
  assert.equal(consent(GIT_HOOKS).status, 0);
  assert.equal(flow('start', '--again').status, 0);
  answer('confirm', 'stack', 'choices');
  assert.equal(consent('review').status, 0);
  assert.deepEqual(setupIn(copy).records.consent.hooks, ['review']);
});

test('the user is told when a copy that has gone further keeps other choices', (t) => {
  const { copy, flow, flowIn, answer, consent } = bothPlaces(t);
  answer('confirm', 'stack', 'choices');
  assert.equal(consent(GIT_HOOKS).status, 0);
  assert.equal(flowIn(copy, 'done', 'branch').status, 0);
  assert.equal(flow('start', '--again').status, 0);
  answer('confirm', 'stack', 'choices');
  const { status, output } = consent('review');
  assert.equal(status, 0);
  assert.match(output, /copy keeps its own choices/);
  assert.notDeepEqual(setupIn(copy).records.consent.hooks, ['review']);
});

test('a no to every tool reaches the copy too', (t) => {
  const { copy, flow } = bothPlaces(t, { 'src/start.js': 'export const start = 1;\n' });
  assert.equal(flow('done', 'retell', '--text', 'A page').status, 0);
  assert.equal(flow('done', 'confirm', ...WORDS).status, 0);
  assert.equal(flow('done', 'tests-today', '--command', 'node --version').status, 0);
  assert.equal(flow('decline', 'choices', '--answer', 'Nothing new').status, 0);
  assert.equal(setupIn(copy).records.choices.state, 'declined');
});

test('a damaged copy does not lose the answers in the project', (t) => {
  const { folder, copy, answer, consent } = bothPlaces(t);
  answer('confirm', 'stack', 'choices');
  writeFileSync(join(copy, FILE), '{');
  const { status, output } = consent('review');
  assert.equal(status, 0, output);
  assert.match(output, /answers could not be saved in the copy/);
  assert.deepEqual(setupIn(folder).records.consent.hooks, ['review']);
});

test('a hook that was turned off in the copy is never turned on again in silence', (t) => {
  const { copy, flow, flowIn, answer, consent } = bothPlaces(t);
  answer('confirm', 'stack', 'choices');
  assert.equal(consent(GIT_HOOKS).status, 0);
  const off = flowIn(copy, 'hooks', '--off', 'protect-main', ...WORDS);
  assert.equal(off.status, 0, off.output);
  assert.equal(flow('start', '--again').status, 0);
  answer('confirm', 'stack', 'choices');
  assert.match(consent(GIT_HOOKS).output, /copy keeps its own choices/);
  assert.equal(setupIn(copy).records.consent.hooks.includes('protect-main'), false);
});
