import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { copyIn, startEarlierPlace } from './earlier-place.mjs';
import { openLockAsUser } from './open-lock.mjs';
import { setupIn } from './setup-in.mjs';
import { createProject } from './temporary-project.mjs';

const SCRIPT = fileURLToPath(new URL('../skills/noslop-setup/scripts/flow.mjs', import.meta.url));
const WORDS = ['--answer', 'My own words'];
const CONSENT = ['done', 'consent', '--hooks', 'review', '--agents', 'none', '--sandbox', 'none', ...WORDS];
const isStarted = (folder) => existsSync(join(folder, '.git/noslop/setup.json'));

function scene(t) {
  const home = mkdtempSync(join(tmpdir(), 'noslop-home-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const project = createProject(t);
  project.commit('Initial commit');
  const flowIn = (folder, ...args) => {
    const env = { ...process.env, HOME: home, USERPROFILE: home };
    const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT, ...args], {
      cwd: folder,
      encoding: 'utf8',
      env,
    });
    openLockAsUser(project.folder);
    return { status, output: `${stdout}${stderr}` };
  };
  const flow = (...args) => flowIn(project.folder, ...args);
  const answerFirst = (place = project.folder) => {
    assert.equal(flowIn(place, 'done', 'retell', '--text', 'A page for neighbours').status, 0);
    for (const step of ['confirm', 'stack', 'choices']) assert.equal(flowIn(place, 'done', step, ...WORDS).status, 0);
  };
  return { home, project, folder: project.folder, flow, flowIn, answerFirst };
}

test('the question shows all four places and starts nothing', (t) => {
  const { folder, flow } = scene(t);
  const { status, output } = flow('where');
  assert.equal(status, 0);
  for (const place of ['shared', 'personal', 'copy', 'both']) assert.match(output, new RegExp(`^  ${place} `, 'm'));
  assert.equal(isStarted(folder), false);
});

test('a place needs the words of the user, and has to be one of the four', (t) => {
  const { folder, flow } = scene(t);
  assert.match(flow('where', '--use', 'personal').output, /--answer/);
  assert.match(flow('where', '--use', 'cloud', ...WORDS).output, /shared, personal, copy or both/);
  assert.equal(isStarted(folder), false);
});

for (const [place, start, choices] of [
  ['shared', (flow) => flow('where', '--use', 'shared', ...WORDS), undefined],
  ['personal of an earlier version', (flow, folder) => startEarlierPlace(flow, folder, 'personal'), 'personal'],
]) {
  test(`the place ${place} decides where the choices are kept, without a second question`, (t) => {
    const { folder, flow, answerFirst } = scene(t);
    assert.equal(start(flow, folder).status, 0);
    answerFirst();
    const other = choices ? 'project' : 'personal';
    assert.match(flow(...CONSENT, '--choices', other).output, /where --use/);
    assert.equal(flow(...CONSENT).status, 0);
    assert.equal(setupIn(folder).records.consent.choices, choices);
    assert.equal(existsSync(join(folder, '.git/noslop/settings.json')), choices === 'personal');
  });
}

test('a copy leaves the project as it was', (t) => {
  const { project, folder, flow } = scene(t);
  const { status, output } = flow('where', '--use', 'copy', ...WORDS);
  assert.equal(status, 0, output);
  assert.equal(setupIn(copyIn(output)).where.use, 'copy');
  assert.equal(isStarted(folder), false);
  assert.equal(project.git('status', '--porcelain'), '');
});

test('an earlier setup in both places still takes one set of answers', (t) => {
  const { folder, flow, flowIn, answerFirst } = scene(t);
  const { copy } = startEarlierPlace(flow, folder, 'both');
  answerFirst();
  assert.equal(flow(...CONSENT).status, 0);
  const { records } = setupIn(copy);
  assert.equal(records.consent.words, 'My own words');
  assert.equal(records.consent.choices, undefined);
  assert.equal(setupIn(folder).records.consent.choices, 'personal');
  assert.equal(records.branch, undefined);
  assert.match(flowIn(copy, 'status').output, /Next: branch/);
});

test('an earlier setup in both places is not ready while the copy is unfinished or gone', (t) => {
  const { folder, flow } = scene(t);
  const { copy } = startEarlierPlace(flow, folder, 'both');
  const setup = setupIn(folder);
  setup.path = 'existing';
  setup.records = {
    retell: {},
    confirm: {},
    'tests-today': {},
    choices: { state: 'declined' },
    report: { state: 'done' },
  };
  writeFileSync(join(folder, '.git/noslop/setup.json'), JSON.stringify(setup));
  const unfinished = flow('status');
  assert.equal(unfinished.status, 1);
  assert.match(unfinished.output, /copy[\s\S]*NOT ready/);
  rmSync(copy, { recursive: true });
  const gone = flow('status');
  assert.equal(gone.status, 1);
  assert.match(gone.output, /is gone/);
});

test('both starts nothing when the copy cannot be made', (t) => {
  const { project, folder, flow } = scene(t);
  project.write('unsaved.txt', 'not committed');
  assert.equal(flow('where', '--use', 'both', ...WORDS).status, 1);
  assert.equal(isStarted(folder), false);
});

test('a started setup is not replaced without --again, and no copy is left behind', (t) => {
  const { home, folder, flow } = scene(t);
  assert.equal(flow('where', '--use', 'shared', ...WORDS).status, 0);
  assert.match(flow('where', '--use', 'both', ...WORDS).output, /--again/);
  assert.equal(existsSync(join(home, '.noslop')), false);
  const next = flow('where', '--use', 'personal', '--again', ...WORDS);
  assert.equal(setupIn(copyIn(next.output)).where.use, 'personal');
  assert.equal(setupIn(folder).where.use, 'shared');
  const second = flow('where', '--use', 'personal', ...WORDS);
  assert.match(second.output, /--again/);
});

test('a new copy after main has moved keeps the answers and repeats every proof', (t) => {
  const { project, flow, flowIn, folder } = scene(t);
  const first = copyIn(flow('where', '--use', 'copy', ...WORDS).output);
  assert.equal(flowIn(first, 'done', 'retell', '--text', 'A page').status, 0);
  for (const step of ['confirm', 'stack', 'choices']) assert.equal(flowIn(first, 'done', step, ...WORDS).status, 0);
  assert.equal(flowIn(first, ...CONSENT).status, 0);
  assert.equal(flowIn(first, 'done', 'branch').status, 0);
  project.commit('Main has moved');
  const next = flow('draft', '--from', first);
  assert.equal(next.status, 0, next.output);
  const { records, draft } = setupIn(copyIn(next.output));
  assert.equal(draft.base, project.git('rev-parse', 'main'));
  assert.deepEqual(Object.keys(records), ['retell', 'confirm', 'stack', 'choices', 'consent']);
  assert.equal(isStarted(folder), false);
});

test('answers are taken only from a copy of the same project', (t) => {
  const one = scene(t);
  const other = scene(t);
  const copy = copyIn(other.flow('where', '--use', 'copy', ...WORDS).output);
  for (const from of [copy, one.folder]) {
    const { status, output } = one.flow('draft', '--from', from);
    assert.equal(status, 1);
    assert.match(output, /not a private copy of this project/);
  }
  assert.equal(existsSync(join(realpathSync(one.home), '.noslop')), false);
});

test('a damaged setup can be started over in the place that the user chooses', (t) => {
  const { project, flow } = scene(t);
  project.write('.git/noslop/setup.json', '{');
  assert.match(flow('where', '--use', 'personal', ...WORDS).output, /damaged|JSON/);
  const next = flow('where', '--use', 'personal', '--again', ...WORDS);
  assert.equal(setupIn(copyIn(next.output)).where.use, 'personal');
});

for (const place of ['shared', 'personal', 'copy', 'both']) {
  test(`an agent never writes code on the computer with the place ${place}`, (t) => {
    const { folder, flowIn, answerFirst, flow } = scene(t);
    const started = flow('where', '--use', place, ...WORDS);
    const setup = copyIn(started.output) ?? folder;
    answerFirst(setup);
    for (const more of [[], ['--agent-mode', 'local']]) {
      const options = ['--hooks', 'all', '--agents', 'claude', '--sandbox', 'none', ...more, ...WORDS];
      const { status, output } = flowIn(setup, 'done', 'consent', ...options);
      assert.notEqual(status, 0, output);
      assert.equal(setupIn(setup).records.consent, undefined);
    }
  });
}
