import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { continueTask, taskToResume } from '../skills/noslop-setup/scripts/flow/continue-task.mjs';
import { prepareSource } from '../skills/noslop-setup/templates/shared/checks/agents/host-state.mjs';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { createProject } from './temporary-project.mjs';

const NAME = 'noslop-11111111-1111-4111-8111-111111111111';
const WORK = { task: 'Go on', seconds: 60 };

function scene(t) {
  const project = createProject(t);
  writeFileSync(join(project.folder, 'first.txt'), 'first\n');
  project.commit('First');
  const repository = new Repository(project.folder);
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'noslop-tasks-')));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  const base = repository.commitOf('HEAD');
  const source = realpathSync.native(prepareSource(root, project.folder, base));
  const inSandbox = join(root, 'inside');
  const git = (folder, ...args) => execFileSync('git', args, { cwd: folder, encoding: 'utf8', stdio: 'pipe' }).trim();
  git(root, 'clone', '--quiet', source, inSandbox);
  git(source, 'remote', 'add', `sandbox-${NAME}`, `/sandbox/${NAME}`);
  const task = { name: NAME, id: 'one', agent: 'codex', folder: '/private', project: source, base };
  const events = [];
  const api = {
    blockedHosts: '',
    proveNetwork: async () => {},
    execute: async (args) => {
      const [program, ...rest] = args.slice(args.indexOf(NAME) + 1);
      if (rest[0] !== 'config') events.push(program);
      assert.equal(program, 'git');
      git(inSandbox, ...rest.map((word) => (word === '/run/sandbox/source' ? source : word)));
      return { exitCode: 0, stdout: '', stderr: '' };
    },
    verifyTask: async (host) => events.push(`verify ${host.base === base}`),
    runTask: async (_host, _task, work) => {
      events.push('agent');
      api.work = work;
      api.connected = repository.tryGit('remote', 'get-url', `sandbox-${NAME}`);
      return api.answer?.() ?? 'done';
    },
  };
  return { project, repository, task, api, events, base, git, inSandbox };
}

test('the work of an agent that is stopped can still be fetched', async (t) => {
  const { repository, task, api } = scene(t);
  api.answer = () => {
    throw new Error('The time is up.');
  };
  await assert.rejects(continueTask(api, repository, { task, work: WORK }), /time is up/);
  assert.equal(api.connected, `/sandbox/${NAME}`);
  assert.equal(repository.git('remote', 'get-url', `sandbox-${NAME}`), `/sandbox/${NAME}`);
});

test('a task that started before main moved goes on, and gets the new main', async (t) => {
  const { project, repository, task, api, events, git, inSandbox } = scene(t);
  git(inSandbox, 'config', 'user.name', 'Tester');
  git(inSandbox, 'config', 'user.email', 'tester@example.com');
  writeFileSync(join(inSandbox, 'work.txt'), 'work\n');
  git(inSandbox, 'add', '--all');
  git(inSandbox, 'commit', '--quiet', '-m', 'Work');
  for (const name of ['second', 'third']) {
    writeFileSync(join(project.folder, `${name}.txt`), `${name}\n`);
    project.commit(name);
  }
  const newest = repository.commitOf('HEAD');
  repository.git('update-ref', 'refs/remotes/origin/main', newest);
  assert.equal(await continueTask(api, repository, { task, work: WORK }), 'done');
  assert.deepEqual(events, ['verify true', 'git', 'agent']);
  assert.match(api.work.task, new RegExp(`^Go on[\\s\\S]*${newest}[\\s\\S]*git rebase origin/main`));
  assert.equal(git(inSandbox, 'rev-parse', 'origin/main'), newest);
  git(inSandbox, 'rebase', 'origin/main');
  assert.equal(git(inSandbox, 'rev-parse', 'HEAD~1'), newest);
});

test('a task from another branch goes on from where it started', async (t) => {
  const { repository, task, api, events, git, project } = scene(t);
  git(project.folder, 'checkout', '--quiet', '--orphan', 'other');
  project.commit('Another history');
  repository.git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  await continueTask(api, repository, { task, work: WORK });
  assert.deepEqual(events, ['verify true', 'agent']);
  assert.equal(api.work.task, 'Go on');
});

test('a branch that the user works on is never brought into the task as main', async (t) => {
  const { repository, task, api, events, git, project, base } = scene(t);
  repository.git('update-ref', 'refs/remotes/origin/main', base);
  git(project.folder, 'checkout', '--quiet', '-b', 'unfinished');
  writeFileSync(join(project.folder, 'unfinished.txt'), 'unfinished\n');
  project.commit('Not ready');
  await continueTask(api, repository, { task, work: WORK });
  assert.deepEqual(events, ['verify true', 'agent']);
  assert.equal(api.work.task, 'Go on');
});

test('a private setup without a server goes on with the commit that it has', async (t) => {
  const { repository, task, api, events } = scene(t);
  await continueTask(api, repository, { task, work: WORK });
  assert.deepEqual(events, ['verify true', 'agent']);
});

test('a task is resumed with its own agent and mode', () => {
  const saved = { task: { agent: 'codex' }, mode: 'sandbox' };
  assert.equal(taskToResume(saved, { agent: 'codex', mode: 'sandbox' }), saved.task);
  assert.throws(() => taskToResume(saved, { agent: 'claude', mode: 'sandbox' }), /--agent codex/);
  assert.throws(() => taskToResume(saved, { agent: 'codex', mode: 'gatekeeper' }), /mode changed/);
});

test('the agent commits as the person who owns the project, also when the task goes on', async (t) => {
  const { repository, task, api, git, inSandbox } = scene(t);
  repository.git('config', 'user.name', 'Only Here');
  repository.git('config', 'user.email', 'only-here@example.com');
  await continueTask(api, repository, { task, work: WORK });
  writeFileSync(join(inSandbox, 'work.txt'), 'work\n');
  git(inSandbox, 'add', '--all');
  git(inSandbox, 'commit', '--quiet', '-m', 'Work');
  const people = git(inSandbox, 'log', '-1', '--format=%an|%ae|%cn|%ce');
  assert.equal(people, 'Only Here|only-here@example.com|Only Here|only-here@example.com');
});

test('no agent starts when git does not know who owns the project', async (t) => {
  const { repository, task, api, events } = scene(t);
  repository.git('config', 'user.email', '');
  await assert.rejects(continueTask(api, repository, { task, work: WORK }), /user\.email/);
  assert.ok(!events.includes('agent'));
});
