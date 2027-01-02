import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { continueTask } from '../skills/noslop-setup/scripts/flow/continue-task.mjs';
import { followMain } from '../skills/noslop-setup/scripts/follow-main/follow-main.mjs';
import { prepareSource } from '../skills/noslop-setup/templates/shared/checks/agents/host-state.mjs';
import { activeCopy, newOnMain } from './active-copy-fixture.mjs';

const NAME = 'noslop-11111111-1111-4111-8111-111111111111';

const git = (folder, ...args) => execFileSync('git', args, { cwd: folder, encoding: 'utf8', stdio: 'pipe' }).trim();

function startedTask(t, { repo, folder, commit: base }) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'noslop-tasks-')));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  const source = realpathSync.native(prepareSource(root, folder, base));
  const inside = join(root, 'inside');
  git(root, 'clone', '--quiet', source, inside);
  git(source, 'remote', 'add', `sandbox-${NAME}`, `/sandbox/${NAME}`);
  git(inside, 'config', 'user.name', 'Test Person');
  git(inside, 'config', 'user.email', 'test@example.com');
  writeFileSync(join(inside, 'work.txt'), 'work\n');
  git(inside, 'add', '--all');
  git(inside, 'commit', '--quiet', '-m', 'Work');
  const told = [];
  const api = {
    blockedHosts: '',
    proveNetwork: async () => {},
    execute: async (args) => {
      const words = args.slice(args.indexOf(NAME) + 2);
      git(inside, ...words.map((word) => (word === '/run/sandbox/source' ? source : word)));
      return { exitCode: 0, stdout: '', stderr: '' };
    },
    verifyTask: async () => {},
    runTask: async (_host, _task, { task }) => told.push(task),
  };
  const task = { name: NAME, id: 'one', agent: 'codex', folder: '/private', project: source, base };
  return { goOn: () => continueTask(api, repo, { task, work: { task: 'Go on', seconds: 60 } }), inside, told };
}

test('a task that started before the copy moved becomes one commit on the new base', async (t) => {
  const box = activeCopy(t);
  const { goOn, inside, told } = startedTask(t, box);
  newOnMain(box, 'game.txt');
  const moved = followMain(box.repo);
  await goOn();
  assert.match(told[0], new RegExp(`${moved}[\\s\\S]*git rebase origin/main`));
  git(inside, 'rebase', '--quiet', 'origin/main');
  assert.equal(git(inside, 'rev-list', '--parents', '-1', 'HEAD').split(' ')[1], moved);
  assert.equal(git(inside, 'show', 'HEAD:game.txt'), 'New work');
});

test('a task is told nothing when the copy has not moved', async (t) => {
  const { goOn, told } = startedTask(t, activeCopy(t));
  await goOn();
  assert.deepEqual(told, ['Go on']);
});
