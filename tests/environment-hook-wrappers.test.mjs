import assert from 'node:assert/strict';
import { chmodSync, existsSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { openEnvironment } from './environment-dashboard.mjs';
import { createProtectedProject } from './walk-the-flow.mjs';

const EVENTS = ['pre-commit', 'pre-merge-commit', 'commit-msg', 'pre-push'];
const CHOSEN = ['protect-main', 'check-commit', 'check-push', 'ai-names', 'review'];
const THROUGH = /^From NoSlop, through another script\. The checks last started .*\d{1,2}[:.]\d{2}/;
const NOT_SEEN = /It starts another script, and this page has not seen the checks start through it yet/;
const ONE_HOUR = 3_600_000;
const ONE_YEAR = 365 * 24 * ONE_HOUR;

const fromNow = (offset) => new Date(Date.now() + offset);
const changedAt = (path, time) => utimesSync(path, time, time);

function createWrappingProject(t) {
  const project = createProtectedProject(t, { hooks: CHOSEN.join(','), agents: 'codex' });
  project.git('switch', '--quiet', 'main');
  const checks = join(project.folder, 'checks/hooks/git-hook.mjs').replaceAll('\\', '/');
  project.write('my-hooks/start.sh', `exec node "${checks}" "$@"\n`);
  project.write('message.txt', 'Add a page\n');
  return project;
}

function writeHook(project, event, lines) {
  const path = join(project.folder, '.git/hooks', event);
  project.write(`.git/hooks/${event}`, `#!/bin/sh\n${lines.join('\n')}\n`);
  chmodSync(path, 0o755);
  changedAt(path, fromNow(-ONE_HOUR));
}

const startScript = (project, event) =>
  `exec sh "${project.folder.replaceAll('\\', '/')}/my-hooks/start.sh" ${event} "$@"`;

const wrap = (project, events, ...first) =>
  events.forEach((event) => {
    writeHook(project, event, [...first, startScript(project, event)]);
  });

function runWithGit(project, event, folder = project.folder) {
  const args = event === 'commit-msg' ? ['--', join(project.folder, 'message.txt')] : [];
  try {
    project.git('-C', folder, 'hook', 'run', event, ...args);
  } catch (error) {
    assert.equal(typeof error.status, 'number');
  }
}

function savedFiles(project) {
  const folder = join(project.folder, '.git/noslop');
  const names = existsSync(folder) ? readdirSync(folder, { recursive: true }) : [];
  const paths = names.map((name) => join(folder, name)).filter((path) => statSync(path).isFile());
  return new Map(paths.map((path) => [path, `${statSync(path).mtimeMs} ${readFileSync(path, 'utf8')}`]));
}

function runAndFindSaved(project, event) {
  const before = savedFiles(project);
  runWithGit(project, event);
  const made = [...savedFiles(project)].filter(([path, state]) => before.get(path) !== state).map(([path]) => path);
  assert.ok(made.length > 0, 'the run saved nothing in the noslop folder');
  return made;
}

function moveToFuture(path) {
  const future = fromNow(ONE_YEAR);
  const text = readFileSync(path, 'utf8')
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:\d\d)?/g, future.toISOString())
    .replace(/\b\d{13}\b/g, String(future.getTime()))
    .replace(/\b\d{10}\b/g, String(Math.floor(future.getTime() / 1000)));
  writeFileSync(path, text);
  changedAt(path, future);
}

function breakTime(path) {
  writeFileSync(path, 'not a time');
  changedAt(path, new Date(0));
}

test('1: a start through git in a worktree is saved for that event only, and the main folder sees it', async (t) => {
  const project = createWrappingProject(t);
  wrap(project, ['pre-commit', 'pre-push'], ': NoSlop');
  const worktree = join(project.folder, '.worktrees/other');
  project.git('worktree', 'add', '--quiet', '-b', 'other', worktree);
  runWithGit(project, 'pre-push', worktree);
  const { find } = await openEnvironment(t, project);
  assert.match(find('Git hooks', 'pre-push').summary, THROUGH);
  assert.match(find('Git hooks', 'pre-commit').summary, NOT_SEEN);
});

test('1: when the start cannot be saved, the hook works as before', (t) => {
  const project = createWrappingProject(t);
  const noslop = join(project.folder, '.git/noslop');
  rmSync(noslop, { recursive: true, force: true });
  writeFileSync(noslop, 'a file where the folder belongs');
  const run = () => project.runInProject('checks/hooks/git-hook.mjs', 'commit-msg', 'message.txt');
  assert.equal(run().status, 0);
  project.write('message.txt', 'Add a page\n\nCo-Authored-By: Claude <noreply@anthropic.com>\n');
  assert.equal(run().status, 1);
});

test('2: a hook that starts the checks itself stays From NoSlop after a run', async (t) => {
  const project = createWrappingProject(t);
  runWithGit(project, 'pre-push');
  const { find } = await openEnvironment(t, project);
  assert.equal(find('Git hooks', 'pre-push').state, 'passed');
  assert.equal(find('Git hooks', 'pre-push').summary, 'From NoSlop');
});

test('3: after the checks started through another script, the hooks are connected', async (t) => {
  const project = createWrappingProject(t);
  wrap(project, EVENTS, ': NoSlop');
  EVENTS.forEach((event) => {
    runWithGit(project, event);
  });
  const { find } = await openEnvironment(t, project);
  for (const event of EVENTS) {
    assert.equal(find('Git hooks', event).state, 'passed', event);
    assert.match(find('Git hooks', event).summary, THROUGH);
  }
  for (const name of CHOSEN) {
    assert.equal(find('NoSlop hooks', name).state, 'passed', name);
  }
});

test('4: before the checks were seen, another script is unknown and not a problem', async (t) => {
  const project = createWrappingProject(t);
  wrap(project, EVENTS, ': NoSlop');
  const { find } = await openEnvironment(t, project);
  for (const event of EVENTS) {
    assert.equal(find('Git hooks', event).state, 'warned', event);
    assert.match(find('Git hooks', event).summary, NOT_SEEN);
  }
  for (const name of CHOSEN) {
    assert.equal(find('NoSlop hooks', name).state, 'warned', name);
    assert.match(find('NoSlop hooks', name).summary, NOT_SEEN);
  }
});

test('5: a NoSlop hook that starts nothing stays a problem', async (t) => {
  const project = createWrappingProject(t);
  writeHook(project, 'pre-push', [': NoSlop', 'exit 0', startScript(project, 'pre-push')]);
  writeHook(project, 'pre-commit', [': NoSlop']);
  const { find } = await openEnvironment(t, project);
  assert.equal(find('Git hooks', 'pre-push').state, 'failed');
  assert.equal(find('Git hooks', 'pre-commit').state, 'failed');
  assert.equal(find('NoSlop hooks', 'check-push').state, 'failed');
});

test('6: a NoSlop hook for an event that no NoSlop hook uses is never a problem', async (t) => {
  const project = createWrappingProject(t);
  wrap(project, ['post-checkout'], ': NoSlop');
  writeHook(project, 'post-merge', [': NoSlop', 'exit 0']);
  const { find } = await openEnvironment(t, project);
  for (const event of ['post-checkout', 'post-merge']) {
    assert.equal(find('Git hooks', event).state, 'passed', event);
    assert.match(find('Git hooks', event).summary, /^Starts a script of its own/);
  }
});

const UNPROVEN = {
  'in the future': (_project, saved) => saved.forEach(moveToFuture),
  broken: (_project, saved) => saved.forEach(breakTime),
  'older than the hook file': (project) => changedAt(join(project.folder, '.git/hooks/pre-push'), fromNow(60_000)),
};

for (const [kind, spoil] of Object.entries(UNPROVEN)) {
  test(`7: a saved time that is ${kind} proves nothing`, async (t) => {
    const project = createWrappingProject(t);
    wrap(project, ['pre-push'], ': NoSlop');
    const saved = runAndFindSaved(project, 'pre-push');
    assert.match((await openEnvironment(t, project)).find('Git hooks', 'pre-push').summary, THROUGH);
    spoil(project, saved);
    const { find } = await openEnvironment(t, project);
    assert.equal(find('Git hooks', 'pre-push').state, 'warned');
    assert.match(find('Git hooks', 'pre-push').summary, NOT_SEEN);
    assert.equal(find('NoSlop hooks', 'check-push').state, 'warned');
  });
}

test('8: without the NoSlop line and without a start, a hook is shown as today', async (t) => {
  const project = createWrappingProject(t);
  wrap(project, ['pre-push']);
  const { find } = await openEnvironment(t, project);
  assert.equal(find('Git hooks', 'pre-push').state, 'passed');
  assert.equal(find('Git hooks', 'pre-push').summary, 'Not from NoSlop');
  assert.equal(find('NoSlop hooks', 'check-push').state, 'failed');
});

test('8: without the NoSlop line, a hook is connected once the checks started through it', async (t) => {
  const project = createWrappingProject(t);
  wrap(project, ['pre-push']);
  runWithGit(project, 'pre-push');
  const { find } = await openEnvironment(t, project);
  assert.equal(find('Git hooks', 'pre-push').state, 'passed');
  assert.match(find('Git hooks', 'pre-push').summary, THROUGH);
  assert.equal(find('NoSlop hooks', 'check-push').state, 'passed');
});
