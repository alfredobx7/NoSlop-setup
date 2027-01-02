import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openWhenReady, endLock } from '../skills/noslop-setup/scripts/early-lock/early-lock.mjs';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { createProject } from './temporary-project.mjs';
import { SCRIPTS, FLOW, CLAUDE, CODEX, WORDS, RETELL, OWN_HOOK, scene, finish } from './early-lock-scene.mjs';

for (const place of ['shared', 'personal', 'copy', 'both']) {
  test(`the agents are locked as soon as the place ${place} is chosen`, (t) => {
    const { project, started, mayRun } = scene(t, place);
    for (const file of [CLAUDE, CODEX]) {
      assert.equal(mayRun('npm install left-pad', { file }), false);
      assert.equal(mayRun('echo "1" > start.js', { file }), false);
      assert.equal(mayRun('', { file, tool: 'Write', input: { file_path: 'start.js', content: '1' } }), false);
      assert.equal(mayRun('', { file, tool: 'WebSearch', input: { query: 'games' } }), true);
      assert.equal(mayRun(`${FLOW} status`, { file }), true);
    }
    assert.match(started.output, /locked now/);
    assert.equal(project.git('status', '--porcelain'), '');
  });
}

test('the steps of the setup run with the words of the user', (t) => {
  const { mayRun } = scene(t, 'personal');
  for (const words of [
    'done confirm --answer "Ja, det är rätt! (kör)"',
    'done consent --hooks review,dashboard --agents all --sandbox docker --answer "Yes"',
    'done trial --error "Project lint|src/trial.js|debugger;"',
    'do commit --text "Add the checks"',
  ]) {
    assert.equal(mayRun(`${FLOW} ${words}`), true, words);
  }
  assert.equal(mayRun(`node "${SCRIPTS}/look-at-project.mjs"`), true);
  assert.equal(
    mayRun(`node "${SCRIPTS}/add-checks.mjs" --for web --tests "node --test" --test-file "node --test"`),
    true,
  );
  assert.equal(mayRun(`${FLOW} status`, { tool: 'PowerShell' }), true);
});

test('nothing else hides behind a step of the setup', (t) => {
  const { mayRun } = scene(t, 'personal');
  for (const command of [
    `${FLOW} status && npm install`,
    `${FLOW} status; npm install`,
    `${FLOW} status | sh`,
    `${FLOW} status\nnpm install`,
    `${FLOW} status > start.js`,
    `${FLOW} status &`,
    `${FLOW} done confirm --answer "$(npm install)"`,
    `${FLOW} done confirm --answer "\`npm install\`"`,
    `${FLOW} done confirm --answer "a\\" ; npm install"`,
    `${FLOW} done confirm --answer "“; npm install; “"`,
    `${FLOW} done tests-today --command "npm install"`,
    `${FLOW} done tests-today "--command" "npm install"`,
    `${FLOW} done tests-today --command=ls`,
    `node "${SCRIPTS}/add-checks.mjs" --project "/tmp" --for web`,
    `${FLOW} unlock`,
    `${FLOW} "unlock"`,
    `${FLOW} remove-lock`,
    `${FLOW} --again unlock`,
    `node "${SCRIPTS}/work.mjs"`,
    `node "${SCRIPTS}/approve-rules.mjs" one`,
    `node "${SCRIPTS}/../scripts/flow.mjs" status`,
    `NODE_OPTIONS=--require=./start.js ${FLOW} status`,
    'node flow.mjs status',
  ]) {
    assert.equal(mayRun(command), false, command);
  }
  assert.equal(mayRun(`${FLOW} status`, { cwd: tmpdir() }), false);
});

test('a step runs in the copy, and in no other folder', (t) => {
  const { copy, mayRun } = scene(t, 'copy');
  const place = copy.replaceAll('\\', '/');
  assert.equal(mayRun(`cd "${place}" && ${FLOW} status`), true);
  assert.equal(mayRun(`cd "${place}"; ${FLOW} status`, { tool: 'PowerShell' }), true);
  assert.equal(mayRun(`${FLOW} status`, { cwd: copy }), true);
  assert.equal(mayRun(`cd "${place}" && npm install`), false);
  assert.equal(mayRun(`cd "${tmpdir()}" && ${FLOW} status`), false);
});

test('the setup stops until the lock is seen to refuse', (t) => {
  const { flow, mayRun } = scene(t, 'earlier personal');
  assert.match(flow(...RETELL).output, /try-lock/);
  const notRefused = flow('try-lock');
  assert.equal(notRefused.status, 1);
  assert.match(notRefused.output, /NOT on/);
  assert.equal(flow(...RETELL).status, 1);
  assert.equal(mayRun(`${FLOW} try-lock`), false);
  assert.equal(flow(...RETELL).status, 0);
  assert.equal(flow('start', '--again').status, 0);
  assert.match(flow(...RETELL).output, /try-lock/);
});

test('the steps in a copy need the lock of the project', (t) => {
  const { copy, flowIn, mayRun } = scene(t, 'copy');
  assert.match(flowIn(copy, ...RETELL).output, /try-lock/);
  assert.equal(mayRun(`${FLOW} try-lock`), false);
  assert.equal(flowIn(copy, ...RETELL).status, 0);
});

test('a no to every agent never opens the lock, because only the user can', (t) => {
  const { flow, mayRun } = scene(t, 'earlier personal');
  mayRun(`${FLOW} try-lock`);
  assert.equal(flow(...RETELL).status, 0);
  for (const step of ['confirm', 'stack', 'choices']) assert.equal(flow('done', step, ...WORDS).status, 0);
  const none = ['--hooks', 'none', '--agents', 'none', '--sandbox', 'none'];
  assert.equal(flow('done', 'consent', ...none, ...WORDS).status, 0);
  assert.match(flow('do', 'check').output, /remove-lock/);
  assert.match(flow('done', 'branch').output, /remove-lock/);
  const byAnAgent = flow('remove-lock');
  assert.equal(byAnAgent.status, 1);
  assert.match(byAnAgent.output, /only a person/);
  assert.equal(mayRun('npm install'), false);
});

test('the user takes the lock away, and the hooks of the user are kept', (t) => {
  const { project, folder, flow } = scene(t, 'earlier personal');
  assert.equal(existsSync(join(folder, CODEX)), true);
  endLock(new Repository(folder));
  assert.equal(existsSync(join(folder, CODEX)), false);
  assert.equal(existsSync(join(folder, CLAUDE)), false);
  const own = { model: 'my-model', hooks: { PreToolUse: [OWN_HOOK], Stop: [OWN_HOOK] } };
  project.write(CLAUDE, JSON.stringify(own));
  assert.equal(flow('start', '--again').status, 0);
  assert.equal(flow('start', '--again').status, 0);
  assert.equal(JSON.parse(project.read(CLAUDE)).hooks.PreToolUse.length, 2);
  endLock(new Repository(folder));
  assert.deepEqual(JSON.parse(project.read(CLAUDE)), own);
  assert.throws(() => endLock(new Repository(folder)), /No setup holds a lock/);
});

test('hooks that the project shares are never changed, and the user is told', (t) => {
  const shared = JSON.stringify({ hooks: {} });
  const { project, started, flow } = scene(t, 'earlier personal', { [CODEX]: shared });
  assert.equal(project.read(CODEX), shared);
  assert.match(started.output, /Codex is not locked/);
  for (const step of [['try-lock'], RETELL]) assert.match(flow(...step).output, / remove-lock/);
});

test('a finished copy gives the project back as it was', (t) => {
  const { folder, copy } = scene(t, 'copy');
  openWhenReady(new Repository(copy));
  assert.equal(existsSync(join(folder, CLAUDE)), true);
  finish(copy);
  openWhenReady(new Repository(copy));
  for (const file of [CLAUDE, CODEX, '.git/noslop/lock.json'])
    assert.equal(existsSync(join(folder, file)), false, file);
});

test('with both places of an earlier version the steps stay open until both are ready', (t) => {
  const { folder, copy, mayRun } = scene(t, 'earlier both');
  finish(folder, { choices: 'personal' });
  openWhenReady(new Repository(folder));
  assert.equal(mayRun(`${FLOW} status`), true);
  finish(copy);
  openWhenReady(new Repository(copy));
  for (const file of [CLAUDE, '.git/noslop/lock.json']) assert.equal(existsSync(join(folder, file)), false, file);
});

test('a linked worktree is refused before anything starts', (t) => {
  const project = createProject(t);
  project.commit('Initial commit');
  const linked = `${project.folder}-linked`;
  t.after(() => rmSync(linked, { recursive: true, force: true }));
  project.git('worktree', 'add', '--quiet', linked);
  const { status, stderr } = spawnSync(process.execPath, [`${SCRIPTS}/flow.mjs`, 'start'], {
    cwd: linked,
    encoding: 'utf8',
  });
  assert.equal(status, 1);
  assert.match(stderr, /linked worktree/);
  assert.equal(existsSync(join(project.folder, '.git/noslop/setup.json')), false);
});
