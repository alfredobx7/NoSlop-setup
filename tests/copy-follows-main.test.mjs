import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { activeBase } from '../skills/noslop-setup/templates/shared/checks/agents/activation.mjs';
import { finishMove, followMain } from '../skills/noslop-setup/scripts/follow-main/follow-main.mjs';
import { activeCopy, newOnMain } from './active-copy-fixture.mjs';

const changed = (repo, from, to) => repo.git('diff', '--name-status', '--no-renames', from, to);

test('a copy gets the newest main under the same rules, and is still ready', (t) => {
  const box = activeCopy(t);
  const { repo, folder, commit, read, flow } = box;
  const rules = changed(repo, read().draft.base, commit);
  const main = newOnMain(box, 'game.txt');
  const moved = followMain(repo);
  assert.equal(moved, repo.commitOf('HEAD'));
  assert.notEqual(moved, commit);
  assert.equal(readFileSync(join(folder, 'game.txt'), 'utf8').trim(), 'New work');
  assert.equal(changed(repo, main, moved), rules);
  assert.equal(activeBase(repo), moved);
  assert.equal(repo.commitOf('refs/heads/main'), main);
  const status = flow('status');
  assert.equal(status.status, 0, status.text);
});

test('a task from before the move still starts from a part of the new base', (t) => {
  const box = activeCopy(t);
  newOnMain(box, 'one.txt');
  const first = followMain(box.repo);
  newOnMain(box, 'two.txt');
  const second = followMain(box.repo);
  for (const earlier of [box.commit, first])
    assert.notEqual(box.repo.tryGit('merge-base', '--is-ancestor', earlier, second), null);
});

test('nothing moves when main has not moved', (t) => {
  const { repo, commit } = activeCopy(t);
  assert.equal(followMain(repo), null);
  assert.equal(repo.commitOf('HEAD'), commit);
});

test('a project on GitHub follows main there, and not what is only on this computer', (t) => {
  const box = activeCopy(t);
  const { project, repo, folder } = box;
  const origin = join(box.home, 'origin.git');
  project.git('init', '--quiet', '--bare', origin);
  project.git('remote', 'add', 'origin', origin);
  const shared = newOnMain(box, 'shared.txt');
  project.git('push', '--quiet', origin, 'main');
  newOnMain(box, 'only-here.txt');
  followMain(repo);
  assert.equal(repo.commitOf('refs/heads/main'), shared);
  assert.equal(existsSync(join(folder, 'only-here.txt')), false);
});

test('a file of the project never replaces a rule, and the copy stays as it was', (t) => {
  const box = activeCopy(t);
  for (const file of ['checks/settings.json', 'CHECKS/Settings.json']) {
    box.project.git('reset', '--quiet', '--hard', box.read().draft.base);
    newOnMain(box, file, '{}\n');
    assert.throws(() => followMain(box.repo), /Nothing was started: main has new versions of files.*settings\.json/i);
    assert.equal(box.repo.commitOf('HEAD'), box.commit);
    assert.equal(activeBase(box.repo), box.commit);
  }
});

test('a main with a changed history stops the copy', (t) => {
  const box = activeCopy(t);
  box.project.git('commit', '--quiet', '--amend', '--allow-empty', '-m', 'Another start');
  assert.throws(() => followMain(box.repo), /history/);
  assert.equal(activeBase(box.repo), box.commit);
});

test('a move that was interrupted is finished the next time', (t) => {
  const box = activeCopy(t);
  const { repo, folder, commit } = box;
  newOnMain(box, 'game.txt');
  const pin = readFileSync(`${folder}.active.json`, 'utf8');
  const powerCut = () => {
    throw new Error('The power went out');
  };
  assert.throws(() => followMain(repo, powerCut), /power went out/);
  assert.equal(repo.commitOf('HEAD'), commit);
  assert.equal(readFileSync(`${folder}.active.json`, 'utf8'), pin);
  finishMove(repo);
  assert.equal(activeBase(repo), repo.commitOf('HEAD'));
  assert.equal(existsSync(join(folder, 'game.txt')), true);
});

test('rules that were changed after the approval are never taken along', (t) => {
  const box = activeCopy(t);
  const { repo, folder } = box;
  writeFileSync(join(folder, 'checks', 'settings.json'), '{}\n');
  newOnMain(box, 'game.txt');
  assert.throws(() => followMain(repo), /incomplete or changed/);
});

test('a project with a .gitignore and an AGENTS.md of its own follows main too', (t) => {
  const box = activeCopy(t, { '.gitignore': 'dist\n', 'AGENTS.md': 'Be kind.\n' });
  const { repo, commit, folder } = box;
  const before = ['.gitignore', 'AGENTS.md'].map((file) => repo.read(commit, file));
  newOnMain(box, 'game.txt');
  const moved = followMain(repo);
  assert.deepEqual(
    ['.gitignore', 'AGENTS.md'].map((file) => repo.read(moved, file)),
    before,
  );
  assert.equal(existsSync(join(folder, 'game.txt')), true);
});

test('a project on GitHub without main there follows main on this computer', (t) => {
  const box = activeCopy(t);
  const origin = join(box.home, 'origin.git');
  box.project.git('init', '--quiet', '--bare', origin);
  box.project.git('remote', 'add', 'origin', origin);
  const main = newOnMain(box, 'game.txt');
  followMain(box.repo);
  assert.equal(box.repo.commitOf('refs/heads/main'), main);
});

test('the original project gets no new branches or refs', (t) => {
  const box = activeCopy(t);
  const { project, repo } = box;
  const origin = join(box.home, 'origin.git');
  project.git('init', '--quiet', '--bare', origin);
  project.git('remote', 'add', 'origin', origin);
  const start = project.git('rev-parse', 'main');
  newOnMain(box, 'game.txt');
  project.git('push', '--quiet', origin, 'main');
  project.git('reset', '--quiet', '--hard', start);
  const refs = project.git('for-each-ref');
  assert.notEqual(followMain(repo), null);
  assert.equal(project.git('for-each-ref'), refs);
});

function withOlderChecks({ repo, folder, read, save }) {
  repo.git('rm', '--quiet', 'checks/agents/rules-of-copy.mjs');
  repo.git('commit', '--quiet', '--amend', '--no-edit');
  const commit = repo.commitOf('HEAD');
  const setup = read();
  setup.records.placement.commit = commit;
  save(setup);
  writeFileSync(`${folder}.active.json`, JSON.stringify({ commit, approved: setup }));
  return commit;
}

test('a copy with older checks stays where it is and keeps working', (t) => {
  const box = activeCopy(t);
  const commit = withOlderChecks(box);
  newOnMain(box, 'game.txt');
  assert.equal(followMain(box.repo), null);
  assert.equal(activeBase(box.repo), commit);
});

for (const file of [
  'checks/extra.mjs',
  'checks/rules/extra.yml',
  '.gitleaksignore',
  'src/biome.json',
  '.claude/settings.local.json',
  '.agents/skills/noslop-setup/scripts/work.mjs',
  'vitest.workspace.ts',
  '.biomeignore',
]) {
  test(`${file} on main is never taken in as a rule without the user`, (t) => {
    const box = activeCopy(t);
    newOnMain(box, file, '{}\n');
    assert.throws(() => followMain(box.repo), /Only the user approves other rules/);
    assert.equal(activeBase(box.repo), box.commit);
  });
}
