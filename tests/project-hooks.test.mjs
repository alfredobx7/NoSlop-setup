import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { endLock } from '../skills/noslop-setup/scripts/early-lock/early-lock.mjs';
import { closeWriting, openAsUser } from '../skills/noslop-setup/scripts/early-lock/opening.mjs';
import { hasOtherHooks, settleHooks } from '../skills/noslop-setup/scripts/project-side/project-hooks.mjs';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { hookText } from '../skills/noslop-setup/templates/shared/checks/hooks/hook-text.mjs';
import { SESSION_VARIABLES } from '../skills/noslop-setup/templates/shared/checks/hooks/agent-session.mjs';
import { areGitHooksOn } from '../skills/noslop-setup/templates/shared/checks/hooks/git-hooks-on.mjs';
import { handOver } from '../skills/noslop-setup/scripts/hand-over/hand-over.mjs';
import { activeCopy } from './active-copy-fixture.mjs';
import { approve, CODE, copyOnGitHub, PULL_REQUEST } from './approved-work-fixture.mjs';
import { finish, FLOW, scene, WORDS } from './early-lock-scene.mjs';
import { ready } from './local-place-scene.mjs';

const AGENT = { CLAUDECODE: '1' };
const asPerson = (env) => Object.fromEntries(Object.entries(env).filter(([name]) => !SESSION_VARIABLES.includes(name)));
const SETTINGS = JSON.stringify({
  tools: ['gitleaks'],
  tests: { all: 'node --test', file: ['node', '--test'] },
  ownHooks: 'githooks',
});
const hookIn = (folder, name) => join(folder, '.git', 'hooks', name);

function withRemote(t, place, { isEmpty = false } = {}) {
  const remote = mkdtempSync(join(tmpdir(), 'noslop-remote-'));
  t.after(() => rmSync(remote, { recursive: true, force: true }));
  const git = (...args) => gitAs({}, ...args);
  const gitAs = (session, ...args) => {
    const people = ['-c', 'user.name=Test Person', '-c', 'user.email=test@example.com'];
    const { status, stdout, stderr } = spawnSync('git', [...people, ...args], {
      cwd: place.folder,
      encoding: 'utf8',
      env: { ...asPerson(place.env), ...session },
    });
    return { status, output: stdout + stderr };
  };
  git('init', '--quiet', '--bare', remote);
  git('remote', 'add', 'origin', remote);
  if (!isEmpty) assert.equal(git('push', '--quiet', 'origin', 'main').status, 0);
  const commitOn = (branch, session = {}) => {
    git('switch', '--quiet', '-c', branch);
    writeFileSync(join(place.folder, `${branch}.ts`), 'export {};\n');
    git('add', `${branch}.ts`);
    return gitAs(session, 'commit', '--quiet', '-m', 'Add code');
  };
  return { git, gitAs, commitOn };
}

for (const use of ['personal', 'copy', 'both', 'shared']) {
  test(`with ${use} no code is pushed from the first answer`, (t) => {
    const place = scene(t, use);
    const { git, commitOn } = withRemote(t, place);
    assert.equal(commitOn('base').status, 0);
    const pushed = git('push', 'origin', 'base');
    assert.notEqual(pushed.status, 0);
    assert.match(pushed.output, /Nothing was pushed[\s\S]*gatekeeper/);
  });
}

test('the hooks stay when the user takes the lock away', (t) => {
  const place = scene(t, 'personal');
  const { gitAs, commitOn } = withRemote(t, place);
  endLock(new Repository(place.folder));
  const committed = commitOn('base', AGENT);
  assert.notEqual(committed.status, 0);
  assert.match(committed.output, /agent cannot commit/);
  assert.equal(commitOn('person').status, 0);
  assert.notEqual(gitAs(AGENT, 'push', 'origin', 'person').status, 0);
});

test('a person can send main to an empty project on GitHub, and an agent cannot', (t) => {
  const place = scene(t, 'personal');
  const { git, gitAs } = withRemote(t, place, { isEmpty: true });
  assert.notEqual(gitAs(AGENT, 'push', 'origin', 'main').status, 0);
  const first = git('push', 'origin', 'main');
  assert.equal(first.status, 0, first.output);
});

test('only the exact commit and branch that the gatekeeper approved are pushed', (t) => {
  const place = scene(t, 'personal');
  const { git, commitOn } = withRemote(t, place);
  commitOn('sum');
  const project = new Repository(place.folder);
  const approved = join(place.folder, '.git', 'noslop', 'handed-over');
  mkdirSync(approved);
  writeFileSync(join(approved, project.commitOf('sum')), 'refs/heads/sum');
  assert.notEqual(git('push', 'origin', 'sum:main').status, 0);
  assert.notEqual(git('push', 'origin', 'sum:other').status, 0);
  const pushed = git('push', 'origin', 'sum');
  assert.equal(pushed.status, 0, pushed.output);
  git('commit', '--quiet', '--allow-empty', '-m', 'More');
  assert.notEqual(git('push', 'origin', 'sum').status, 0);
});

test('work that is on GitHub already can get a tag or a branch, but never move main', (t) => {
  const place = scene(t, 'personal');
  const { git, commitOn } = withRemote(t, place);
  git('tag', 'v1', 'main');
  assert.equal(git('push', 'origin', 'v1').status, 0);
  commitOn('sum');
  assert.equal(git('push', '--no-verify', 'origin', 'sum').status, 0);
  assert.notEqual(git('push', 'origin', 'sum:main').status, 0);
  assert.equal(git('push', 'origin', '--delete', 'sum').status, 0);
});

test('hooks left by an earlier attempt are replaced, so that a person can commit', (t) => {
  const place = scene(t, 'personal');
  const { commitOn } = withRemote(t, place);
  for (const name of ['pre-commit', 'pre-merge-commit', 'commit-msg', 'pre-push']) {
    writeFileSync(hookIn(place.folder, name), hookText(name, 'checks/hooks/git-hook.mjs'), { mode: 0o755 });
  }
  assert.notEqual(commitOn('blocked').status, 0);
  settleHooks(new Repository(place.folder));
  assert.equal(commitOn('free').status, 0);
});

test('a hook of the project itself is never changed, and the user is told', (t) => {
  const place = scene(t, 'personal');
  const own = '#!/bin/sh\nexit 0\n';
  writeFileSync(hookIn(place.folder, 'pre-push'), own);
  assert.match(settleHooks(new Repository(place.folder)).join('\n'), /pre-push[\s\S]*Tell the user/);
  assert.equal(readFileSync(hookIn(place.folder, 'pre-push'), 'utf8'), own);
  const project = new Repository(place.folder);
  project.git('config', 'core.hooksPath', '.husky');
  assert.match(settleHooks(project).join('\n'), /\.husky[\s\S]*Tell the user/);
});

test('after the setup only the hooks that the user chose are left', (t) => {
  const place = scene(t, 'personal');
  const project = new Repository(place.folder);
  settleHooks(project, ['check-push']);
  assert.equal(existsSync(hookIn(place.folder, 'pre-push')), true);
  assert.equal(existsSync(hookIn(place.folder, 'pre-commit')), false);
  settleHooks(project, []);
  assert.equal(existsSync(hookIn(place.folder, 'pre-push')), false);
});

test('files without a commit are never taken for work that is on GitHub', (t) => {
  const place = scene(t, 'personal');
  const { git, commitOn } = withRemote(t, place);
  commitOn('sum');
  git('tag', 'files', 'sum^{tree}');
  git('tag', 'one-file', 'sum:sum.ts');
  for (const tag of ['files', 'one-file']) assert.notEqual(git('push', 'origin', tag).status, 0, tag);
});

test('a status in a project with an earlier setup never takes the new hooks away', (t) => {
  const place = scene(t, 'earlier personal');
  finish(place.folder, { choices: 'personal' });
  assert.equal(place.flow('where', '--use', 'personal', '--again', ...WORDS).status, 0);
  assert.equal(existsSync(hookIn(place.folder, 'pre-push')), true);
  place.flow('status');
  assert.equal(existsSync(hookIn(place.folder, 'pre-push')), true);
});

test('with only protect-main a push to main is stopped, and nothing else', (t) => {
  const place = scene(t, 'personal');
  const { git, commitOn } = withRemote(t, place);
  settleHooks(new Repository(place.folder), ['protect-main']);
  assert.equal(commitOn('sum').status, 0);
  assert.notEqual(git('push', 'origin', 'sum:main').status, 0);
  assert.equal(git('push', 'origin', 'sum').status, 0);
});

for (const use of ['personal', 'copy']) {
  test(`with ${use} a missing guard is never called ready before the user says so`, async (t) => {
    const box = await ready(t, use, { hooks: 'check-push' });
    const before = box.inCopy('status');
    assert.equal(before.status, 0, before.output);
    writeFileSync(hookIn(box.folder, 'pre-push'), '#!/bin/sh\nexit 0\n');
    const missing = box.inCopy('status');
    assert.equal(missing.status, 1);
    assert.match(missing.output, /pre-push[\s\S]*NOT ready/);
    assert.equal(box.inCopy('without-hooks').status, 1);
    assert.equal(box.inCopy('without-hooks', ...WORDS).status, 0);
    const accepted = box.inCopy('status');
    assert.equal(accepted.status, 0, accepted.output);
    assert.match(accepted.output, /not guarded against code/);
  });
}

test('an agent never starts the own git hooks of a project with a step of the setup', (t) => {
  const place = scene(t, 'shared');
  place.mayRun(`${FLOW} try-lock`);
  const project = new Repository(place.folder);
  project.git('config', 'core.hooksPath', 'githooks');
  const byAgent = place.flowAs(AGENT, place.folder, 'do', 'branch');
  assert.equal(byAgent.status, 1);
  assert.match(byAgent.output, /hooks of its own/);
  assert.equal(place.flow('do', 'branch').status, 0);
});

for (const [name, files] of [
  ['with hooks of its own', { 'checks/settings.json': SETTINGS }],
  ['without hooks of its own', {}],
]) {
  test(`an agent never runs what it wrote by moving the setup back to a project ${name}`, async (t) => {
    const place = scene(t, 'personal', files);
    const project = new Repository(place.folder);
    mkdirSync(join(place.folder, 'githooks'));
    await openAsUser(project, { ask: async () => 'yes', show: () => {} });
    const write = (file_path) => place.mayRun('', { tool: 'Write', input: { file_path } });
    assert.equal(write('githooks/post-checkout'), name.startsWith('without'));
    const share = ['where', '--use', 'shared', '--again', ...WORDS];
    assert.match(place.flowAs(AGENT, place.folder, ...share).output, /look at the code/);
    assert.match(closeWriting(project), /is closed/);
    assert.equal(place.flowAs(AGENT, place.folder, ...share).status, 1);
    assert.equal(place.flow(...share).status, 0);
    place.mayRun(`${FLOW} try-lock`);
    assert.match(place.flowAs(AGENT, place.folder, 'do', 'branch').output, /look at the code/);
    const byPerson = place.flow('do', 'branch');
    assert.equal(byPerson.status, 0, byPerson.output);
  });
}

test('the own hooks that the checks start count as hooks of the project, and a folder does not', (t) => {
  const own = {
    'checks/settings.json': SETTINGS,
    'githooks/post-checkout': '',
  };
  assert.equal(hasOtherHooks(new Repository(scene(t, 'personal', own).folder)), true);
  const { folder } = scene(t, 'personal');
  mkdirSync(hookIn(folder, 'lib'));
  symlinkSync(hookIn(folder, 'lib'), hookIn(folder, 'linked'), 'junction');
  assert.equal(hasOtherHooks(new Repository(folder)), false);
});

test('the gatekeeper pushes approved code through the hook of a guarded project', async (t) => {
  const box = copyOnGitHub(t);
  const project = new Repository(box.project.folder);
  assert.deepEqual(settleHooks(project), []);
  approve(box, 'sum', CODE);
  const { result } = await handOver(box.repo, 'sum');
  assert.match(result, new RegExp(PULL_REQUEST));
  assert.notEqual(box.onOrigin('rev-parse', 'sum'), '');
  assert.equal(existsSync(join(project.commonFolder, 'hooks', 'pre-push')), true);
});

test('approved code that stays on this computer can be pushed by the user later', async (t) => {
  const box = activeCopy(t);
  const project = new Repository(box.project.folder);
  settleHooks(project);
  approve(box, 'sum', CODE);
  await handOver(box.repo, 'sum');
  const { git } = withRemote(t, { folder: project.folder, env: process.env });
  const pushed = git('push', 'origin', 'sum');
  assert.equal(pushed.status, 0, pushed.output);
});

test('the guard of the project is never taken for the hooks that run the checks', (t) => {
  const place = scene(t, 'shared');
  assert.equal(existsSync(hookIn(place.folder, 'pre-push')), true);
  assert.equal(areGitHooksOn(new Repository(place.folder)), false);
});
