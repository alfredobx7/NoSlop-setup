import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { openLockAsUser } from './open-lock.mjs';
import { createProject } from './temporary-project.mjs';

const SCRIPT = fileURLToPath(new URL('../skills/noslop-setup/scripts/flow.mjs', import.meta.url));
const WORDS = ['--answer', 'My own words'];
const CONSENT = ['done', 'consent', '--hooks', 'review', '--agents', 'none', '--sandbox', 'none', ...WORDS];
const setupIn = (folder) => JSON.parse(readFileSync(join(folder, '.git/noslop/setup.json'), 'utf8'));
const copyIn = (output) => output.match(/^Private setup: (.+)$/m)?.[1];

function scene(t) {
  const home = mkdtempSync(join(tmpdir(), 'noslop-home-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const project = createProject(t);
  project.commit('Initial commit');
  const flowIn = (cwd, ...args) => {
    const env = { ...process.env, HOME: home, USERPROFILE: home };
    const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8', env });
    openLockAsUser(project.folder);
    return { status, output: `${stdout}${stderr}` };
  };
  const answerIn = (folder) => {
    assert.equal(flowIn(folder, 'done', 'retell', '--text', 'A page').status, 0);
    for (const step of ['confirm', 'stack', 'choices']) assert.equal(flowIn(folder, 'done', step, ...WORDS).status, 0);
  };
  return { project, folder: project.folder, flowIn, answerIn, flow: (...args) => flowIn(project.folder, ...args) };
}

test('retelling the project once more keeps the choices on this computer', (t) => {
  const { folder, flow, answerIn } = scene(t);
  assert.equal(flow('where', '--use', 'personal', ...WORDS).status, 0);
  assert.equal(flow('done', 'retell', '--text', 'Wrong').status, 0);
  assert.equal(flow('start', '--again').status, 0);
  answerIn(folder);
  assert.equal(flow(...CONSENT).status, 0);
  assert.equal(setupIn(folder).records.consent.choices, 'personal');
});

test('retelling the project once more does not forget the copy', (t) => {
  const { folder, flow } = scene(t);
  const copy = copyIn(flow('where', '--use', 'both', ...WORDS).output);
  assert.equal(flow('start', '--again').status, 0);
  assert.equal(setupIn(folder).copy, copy);
  assert.equal(flow('where', '--use', 'personal', '--again', ...WORDS).status, 0);
  assert.equal(setupIn(folder).copy, undefined);
});

test('personal hooks are never moved to the project in silence', (t) => {
  const { project, folder, flow, answerIn } = scene(t);
  assert.equal(flow('start').status, 0);
  answerIn(folder);
  project.write('.git/noslop/settings.json', JSON.stringify({ hooks: ['review'] }));
  const { status, output } = flow(...CONSENT);
  assert.equal(status, 1);
  assert.match(output, /--choices personal/);
  assert.equal(flow(...CONSENT, '--choices', 'personal').status, 0);
});

test('the copy of both can also be answered in the copy itself', (t) => {
  const { flow, flowIn, answerIn } = scene(t);
  const copy = copyIn(flow('where', '--use', 'both', ...WORDS).output);
  answerIn(copy);
  const { status, output } = flowIn(copy, ...CONSENT);
  assert.equal(status, 0, output);
  assert.equal(setupIn(copy).records.consent.choices, undefined);
});

test('the project follows the new copy after main has moved', (t) => {
  const { project, folder, flow } = scene(t);
  const first = copyIn(flow('where', '--use', 'both', ...WORDS).output);
  project.commit('Main has moved');
  const next = flow('draft', '--from', first);
  assert.equal(next.status, 0, next.output);
  const second = copyIn(next.output);
  assert.notEqual(second, first);
  assert.equal(setupIn(folder).copy, second);
});

test('an agent without a sandbox is refused after a new start too, and the place is kept', (t) => {
  const { folder, flow, answerIn } = scene(t);
  assert.equal(flow('where', '--use', 'personal', ...WORDS).status, 0);
  assert.equal(flow('start', '--again').status, 0);
  answerIn(folder);
  const { status, output } = flow(
    'done',
    'consent',
    '--hooks',
    'all',
    '--agents',
    'claude',
    '--sandbox',
    'none',
    ...WORDS,
  );
  assert.notEqual(status, 0, output);
  assert.equal(setupIn(folder).records.consent, undefined);
  assert.equal(flow(...CONSENT).status, 0);
  assert.equal(setupIn(folder).records.consent.choices, 'personal');
});
