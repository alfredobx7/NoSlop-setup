import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { followMain } from '../skills/noslop-setup/scripts/follow-main/follow-main.mjs';
import { handOver } from '../skills/noslop-setup/scripts/hand-over/hand-over.mjs';
import { activeBase } from '../skills/noslop-setup/templates/shared/checks/agents/activation.mjs';
import { activeCopy, newOnMain } from './active-copy-fixture.mjs';
import { approve, copyOnGitHub, PULL_REQUEST, CODE, ghCalls, filesOf } from './approved-work-fixture.mjs';

test('approved code becomes a pull request with only the files of the project', async (t) => {
  const box = copyOnGitHub(t, { 'notes.txt': 'The game\n' });
  const { repo, project, onOrigin } = box;
  const refs = project.git('for-each-ref', 'refs/heads', 'refs/noslop');
  const commit = approve(box, 'sum', CODE, {
    record: { minor: ['A name could be shorter'], protectedFiles: ['package.json'] },
  });
  const outcome = await handOver(repo, 'sum');
  assert.equal(outcome.state, 'done');
  assert.match(outcome.result, new RegExp(PULL_REQUEST));
  assert.deepEqual(
    filesOf(onOrigin, 'sum'),
    [...filesOf(project.git.bind(project), 'main'), ...Object.keys(CODE)].sort(),
  );
  assert.equal(onOrigin('rev-parse', 'sum^'), project.git('rev-parse', 'main'));
  assert.equal(onOrigin('rev-list', '--count', 'main..sum'), '1');
  const people = '--format=%an|%ae|%cn|%ce|%B';
  assert.equal(onOrigin('log', '-1', people, 'sum'), repo.git('log', '-1', people, commit));
  const { args, body } = ghCalls(box).find((call) => call.args[1] === 'create');
  assert.ok(args.includes('someone/project') && args.includes('main') && args.includes('Add a sum'));
  assert.match(body, /## What's new[\s\S]*package\.json[\s\S]*## Tests run[\s\S]*A name could be shorter/);
  assert.equal(project.git('for-each-ref', 'refs/heads', 'refs/noslop'), refs);
  assert.equal(activeBase(repo), box.commit);
});

test('a file that is changed or removed in the project follows too', async (t) => {
  const box = copyOnGitHub(t, { 'old.txt': 'old\n', 'kept.txt': 'one\n' });
  approve(box, 'tidy', { 'old.txt': null, 'kept.txt': 'two\n' });
  await handOver(box.repo, 'tidy');
  assert.equal(box.onOrigin('diff', '--name-status', 'main', 'tidy'), 'M\tkept.txt\nD\told.txt');
});

test('a project without GitHub gets a branch on this computer', async (t) => {
  const box = activeCopy(t);
  approve(box, 'sum', CODE);
  const { state, result } = await handOver(box.repo, 'sum');
  assert.equal(state, 'done');
  assert.match(result, /branch "sum" in the project/);
  assert.match(result, /no address on GitHub/);
  assert.equal(box.project.git('rev-parse', 'sum^'), box.project.git('rev-parse', 'main'));
  assert.equal(box.project.git('diff', '--name-only', 'main', 'sum'), Object.keys(CODE).join('\n'));
  assert.equal(box.project.git('rev-parse', '--is-shallow-repository'), 'false');
  assert.equal(box.project.git('for-each-ref', 'refs/noslop'), '');
});

test('a hook of the project is never skipped, so the user pushes', async (t) => {
  const box = copyOnGitHub(t);
  const hooks = join(box.project.folder, '.git', 'hooks');
  mkdirSync(hooks, { recursive: true });
  writeFileSync(join(hooks, 'pre-push'), '#!/bin/sh\nexit 0\n');
  approve(box, 'sum', CODE);
  const { result } = await handOver(box.repo, 'sum');
  assert.match(result, /pre-push[\s\S]*git push/);
  assert.equal(box.onOrigin('for-each-ref', '--format=%(refname)'), 'refs/heads/main');
  assert.notEqual(box.project.git('rev-parse', '--verify', 'sum'), '');
});

test('commits that only the user has are never sent along', async (t) => {
  const box = copyOnGitHub(t);
  const people = ['-c', 'user.name=Test Person', '-c', 'user.email=test@example.com'];
  const other = box.project.git(...people, 'commit-tree', 'main^{tree}', '-m', 'What is on GitHub');
  box.project.git('push', '--quiet', '--force', box.origin, `${other}:refs/heads/main`);
  approve(box, 'sum', CODE);
  const { result } = await handOver(box.repo, 'sum');
  assert.match(result, /not on GitHub yet/);
  assert.equal(box.onOrigin('for-each-ref', '--format=%(refname)'), 'refs/heads/main');
});

test('a branch with other work is never overwritten', async (t) => {
  const box = copyOnGitHub(t);
  box.onOrigin('update-ref', 'refs/heads/sum', 'main');
  approve(box, 'sum', CODE);
  await assert.rejects(handOver(box.repo, 'sum'), /already has a branch "sum"/);
  assert.equal(box.onOrigin('rev-parse', 'sum'), box.onOrigin('rev-parse', 'main'));
});

test('a branch of the user on this computer is never overwritten', async (t) => {
  const box = activeCopy(t);
  box.project.git('branch', 'sum');
  approve(box, 'sum', CODE);
  await assert.rejects(handOver(box.repo, 'sum'), /already has a branch "sum"/);
  assert.equal(box.project.git('rev-parse', 'sum'), box.project.git('rev-parse', 'main'));
});

test('a hand-over that was interrupted goes on with the same commit', async (t) => {
  const box = copyOnGitHub(t);
  approve(box, 'sum', CODE);
  writeFileSync(join(box.home, 'gh-fails'), '');
  await assert.rejects(handOver(box.repo, 'sum'), /gh could not save/);
  const pushed = box.onOrigin('rev-parse', 'sum');
  rmSync(join(box.home, 'gh-fails'));
  assert.match((await handOver(box.repo, 'sum')).result, new RegExp(PULL_REQUEST));
  assert.equal(box.onOrigin('rev-parse', 'sum'), pushed);
});

test('work that was approved before the copy moved keeps its own base', async (t) => {
  const box = copyOnGitHub(t);
  const base = box.project.git('rev-parse', 'main');
  approve(box, 'sum', CODE);
  newOnMain(box, 'game.txt');
  box.project.git('push', '--quiet', box.origin, 'main');
  assert.notEqual(followMain(box.repo), null);
  await handOver(box.repo, 'sum');
  assert.equal(box.onOrigin('rev-parse', 'sum^'), base);
  assert.equal(box.onOrigin('diff', '--name-only', base, 'sum'), Object.keys(CODE).join('\n'));
});

test('without gh the user gets a link, and the branch is pushed', async (t) => {
  const box = copyOnGitHub(t);
  writeFileSync(join(box.home, 'no-gh'), '');
  approve(box, 'sum', CODE);
  const { result } = await handOver(box.repo, 'sum');
  assert.match(result, /https:\/\/github\.com\/someone\/project\/compare\/main\.\.\.sum/);
  assert.notEqual(box.onOrigin('rev-parse', 'sum'), '');
});

for (const [name, change] of [
  ['another push address', ['remote.origin.pushurl', 'https://github.com/other/place.git']],
  ['a rewritten push address', ['url.https://github.com/other/.pushInsteadOf', 'https://github.com/someone/']],
]) {
  test(`${name} never gets the code`, async (t) => {
    const box = copyOnGitHub(t);
    box.project.git('config', ...change);
    approve(box, 'sum', CODE);
    const { result } = await handOver(box.repo, 'sum');
    assert.match(result, /another address[\s\S]*user pushes/);
    assert.deepEqual(ghCalls(box), []);
  });
}

test('what is only on this computer is told to the user and not to GitHub', async (t) => {
  const box = copyOnGitHub(t);
  approve(box, 'sum', CODE, { lookAt: ['These files were copied in: .env.secret-client'] });
  const { result } = await handOver(box.repo, 'sum');
  assert.match(result, /\.env\.secret-client/);
  assert.doesNotMatch(JSON.stringify(ghCalls(box)), /secret-client/);
});

test('a local branch also comes with the warnings', async (t) => {
  const box = activeCopy(t);
  approve(box, 'sum', CODE, { record: { minor: ['A long name'], protectedFiles: ['package.json'] } });
  const { result } = await handOver(box.repo, 'sum');
  assert.match(result, /package\.json[\s\S]*A long name/);
});
