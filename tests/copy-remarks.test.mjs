import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { bothPlaces, FILE, setupIn, WORDS, GIT_HOOKS } from './both-places.mjs';

const CODE = { 'src/start.js': 'export const start = 1;\n' };

function sayNoToEverything(flow) {
  assert.equal(flow('done', 'retell', '--text', 'A page').status, 0);
  assert.equal(flow('done', 'confirm', ...WORDS).status, 0);
  assert.equal(flow('done', 'tests-today', '--command', 'node --version').status, 0);
  return flow('decline', 'choices', '--answer', 'Nothing new');
}

test('the user is told when only the project says no to every tool', (t) => {
  const { copy, flow, flowIn } = bothPlaces(t, CODE);
  assert.equal(flowIn(copy, 'done', 'retell', '--text', 'Told in the copy').status, 0);
  const { status, output } = sayNoToEverything(flow);
  assert.equal(status, 0, output);
  assert.match(output, /copy keeps its own choices/);
  assert.match(output, /questions are then asked again/);
});

test('new answers reach a copy that was made from an older copy', (t) => {
  const { project, folder, flow, answer, consent } = bothPlaces(t);
  answer('confirm', 'stack', 'choices');
  assert.equal(consent(GIT_HOOKS).status, 0);
  project.commit('Main has moved');
  assert.equal(flow('draft', '--from', setupIn(folder).copy).status, 0);
  assert.equal(flow('start', '--again').status, 0);
  answer('confirm', 'stack', 'choices');
  assert.equal(consent('review').status, 0);
  assert.deepEqual(setupIn(setupIn(folder).copy).records.consent.hooks, ['review']);
});

test('a copy without its own record is explained in plain words', (t) => {
  const { copy, answer, consent } = bothPlaces(t);
  answer('confirm', 'stack', 'choices');
  rmSync(join(copy, FILE));
  const { status, output } = consent('review');
  assert.equal(status, 0, output);
  assert.match(output, /setup\.json is missing/);
  assert.match(output, /where --use both --again/);
  assert.doesNotMatch(output, /draft --from/);
  assert.doesNotMatch(output, /TypeError|Cannot read/);
});

test('answers that were given in the copy itself are never replaced in silence', (t) => {
  const { project, folder, copy, flow, flowIn, answer, consent } = bothPlaces(t);
  assert.equal(flowIn(copy, 'done', 'retell', '--text', 'Told in the copy').status, 0);
  for (const step of ['confirm', 'stack', 'choices']) assert.equal(flowIn(copy, 'done', step, ...WORDS).status, 0);
  const own = ['--hooks', 'protect-main', '--agents', 'none', '--sandbox', 'none', ...WORDS];
  assert.equal(flowIn(copy, 'done', 'consent', ...own).status, 0);
  project.commit('Main has moved');
  assert.equal(flow('draft', '--from', copy).status, 0);
  const next = setupIn(folder).copy;
  answer('confirm', 'stack', 'choices');
  assert.match(consent('review').output, /copy keeps its own choices/);
  assert.notDeepEqual(setupIn(next).records.consent.hooks, ['review']);
});

test('a hook that was turned off in an older copy stays off in the next one', (t) => {
  const { project, folder, copy, flow, flowIn, answer, consent } = bothPlaces(t);
  answer('confirm', 'stack', 'choices');
  assert.equal(consent(GIT_HOOKS).status, 0);
  assert.equal(flowIn(copy, 'hooks', '--off', 'protect-main', ...WORDS).status, 0);
  project.commit('Main has moved');
  assert.equal(flow('draft', '--from', copy).status, 0);
  const next = setupIn(folder).copy;
  assert.equal(flow('start', '--again').status, 0);
  answer('confirm', 'stack', 'choices');
  assert.match(consent(GIT_HOOKS).output, /copy keeps its own choices/);
  assert.equal(setupIn(next).records.consent.hooks.includes('protect-main'), false);
});

test('a finished project gives the same advice about a copy without its own record', (t) => {
  const { copy, flow } = bothPlaces(t, CODE);
  assert.equal(sayNoToEverything(flow).status, 0);
  rmSync(join(copy, FILE));
  flow('done', 'report', '--text', 'Nothing new');
  const { output } = flow('status');
  assert.match(output, /setup\.json is missing/);
  assert.match(output, /where --use both --again/);
});
