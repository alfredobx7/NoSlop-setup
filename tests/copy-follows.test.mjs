import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createProject } from './temporary-project.mjs';

const SCRIPT = fileURLToPath(new URL('../skills/noslop-setup/scripts/flow.mjs', import.meta.url));
const WORDS = ['--answer', 'My own words'];
const FILE = '.git/noslop/setup.json';
const setupIn = (folder) => JSON.parse(readFileSync(join(folder, FILE), 'utf8'));

function bothPlaces(t, files = {}) {
  const home = mkdtempSync(join(tmpdir(), 'noslop-home-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const project = createProject(t, files);
  project.commit('Initial commit');
  const flowIn = (cwd, ...args) => {
    const env = { ...process.env, HOME: home, USERPROFILE: home };
    const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8', env });
    return { status, output: `${stdout}${stderr}` };
  };
  const flow = (...args) => flowIn(project.folder, ...args);
  const copy = flow('where', '--use', 'both', ...WORDS).output.match(/^Private setup: (.+)$/m)[1];
  const answer = (...steps) => {
    assert.equal(flow('done', 'retell', '--text', 'A page').status, 0);
    for (const step of steps) assert.equal(flow('done', step, ...WORDS).status, 0);
  };
  const consent = (hooks) =>
    flow('done', 'consent', '--hooks', hooks, '--agents', 'claude', '--sandbox', 'none', ...WORDS);
  return { folder: project.folder, copy, flow, flowIn, answer, consent };
}

test('new answers in the project reach a copy that has not gone further', (t) => {
  const { copy, flow, answer, consent } = bothPlaces(t);
  answer('confirm', 'stack', 'choices');
  assert.equal(consent('all').status, 0);
  assert.equal(flow('start', '--again').status, 0);
  answer('confirm', 'stack', 'choices');
  assert.equal(consent('review').status, 0);
  assert.deepEqual(setupIn(copy).records.consent.hooks, ['review']);
});

test('the user is told when a copy that has gone further keeps other choices', (t) => {
  const { copy, flow, flowIn, answer, consent } = bothPlaces(t);
  answer('confirm', 'stack', 'choices');
  assert.equal(consent('all').status, 0);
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
