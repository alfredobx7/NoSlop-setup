import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { recheckAll } from '../skills/noslop-setup/scripts/builds/recheck.mjs';
import { answerTo } from '../skills/noslop-setup/scripts/builds/tools.mjs';
import { handOver } from '../skills/noslop-setup/scripts/hand-over/hand-over.mjs';
import { stopGuardedFiles } from '../skills/noslop-setup/templates/shared/checks/gatekeeper/guarded-files.mjs';
import { demandReadyText } from '../skills/noslop-setup/templates/shared/checks/gatekeeper/request-text.mjs';
import { settingsFor } from '../skills/noslop-setup/templates/shared/checks/settings-for.mjs';
import { activeCopy, withoutCheck } from './active-copy-fixture.mjs';
import { approve, copyOnGitHub, MESSAGE, CODE } from './approved-work-fixture.mjs';

test('nothing of the environment leaves the computer, also when the code was approved with it', async (t) => {
  const box = copyOnGitHub(t);
  for (const [name, file] of [
    ['rule', 'checks/settings.json'],
    ['case', 'CHECKS/other.json'],
  ]) {
    const commit = approve(box, name, CODE);
    const index = { GIT_INDEX_FILE: join(box.home, `${name}-index`) };
    const blob = box.repo.gitWithInput('{}\n', 'hash-object', '-w', '--stdin');
    box.repo.gitWith(index, 'read-tree', commit);
    box.repo.gitWith(index, 'update-index', '--add', '--cacheinfo', `100644,${blob},${file}`);
    const tree = box.repo.gitWith(index, 'write-tree');
    const wrong = box.repo.git('commit-tree', tree, '-p', box.commit, '-m', MESSAGE);
    box.repo.git('update-ref', `refs/heads/${name}`, wrong);
    writeFileSync(
      join(box.repo.commonFolder, 'noslop', 'gatekeeper', 'handoff', `${name}.json`),
      JSON.stringify({ commit: wrong, minor: [], protectedFiles: [] }),
    );
    const receipts = join(box.repo.commonFolder, 'noslop', 'receipts');
    writeFileSync(join(receipts, `${tree}.json`), JSON.stringify({ checks: [], lookAt: [] }));
    const outcome = await handOver(box.repo, name);
    assert.equal(outcome.again, 'code');
    assert.match(outcome.advice, new RegExp(`environment[\\s\\S]*${file}`));
  }
  assert.equal(box.onOrigin('for-each-ref', '--format=%(refname)'), 'refs/heads/main');
});

test('a text that is not ready goes back to the agent before anything is pushed', async (t) => {
  const box = copyOnGitHub(t);
  approve(box, 'sum', CODE, { message: 'Add a sum\n' });
  const { again, advice } = await handOver(box.repo, 'sum');
  assert.equal(again, 'code');
  assert.match(advice, /What's new/);
  assert.equal(box.onOrigin('for-each-ref', '--format=%(refname)'), 'refs/heads/main');
});

test('a commit that nobody judged is never handed over', async (t) => {
  const box = copyOnGitHub(t);
  approve(box, 'sum', CODE);
  box.repo.git('update-ref', 'refs/heads/sum', box.commit);
  await assert.rejects(handOver(box.repo, 'sum'), /not the commit that was approved/);
  assert.equal(box.onOrigin('for-each-ref', '--format=%(refname)'), 'refs/heads/main');
});

test('code without a green receipt is judged again', async (t) => {
  const box = copyOnGitHub(t);
  const commit = approve(box, 'sum', CODE);
  rmSync(join(box.repo.commonFolder, 'noslop', 'receipts', `${box.repo.treeOf(commit)}.json`));
  assert.equal((await handOver(box.repo, 'sum')).again, 'judge');
});

test('a copy with older checks keeps its branch in the copy', async (t) => {
  const box = copyOnGitHub(t);
  withoutCheck(box, 'checks/gatekeeper/handoff-record.mjs');
  const { state, result } = await handOver(box.repo, 'sum');
  assert.equal(state, 'done');
  assert.match(result, /older[\s\S]*draft --from/);
  assert.equal(box.onOrigin('for-each-ref', '--format=%(refname)'), 'refs/heads/main');
});

test('an approval that is not saved is judged again', async (t) => {
  const box = copyOnGitHub(t);
  approve(box, 'sum', CODE, { record: null });
  assert.equal((await handOver(box.repo, 'sum')).again, 'judge');
});

test('work that was sent back can be approved again and handed over', async (t) => {
  const box = copyOnGitHub(t);
  approve(box, 'sum', CODE, { message: 'Add a sum\n' });
  assert.equal((await handOver(box.repo, 'sum')).again, 'code');
  assert.equal(box.repo.commitOf('refs/heads/sum'), null);
  approve(box, 'sum', CODE);
  assert.equal((await handOver(box.repo, 'sum')).state, 'done');
});

test('an AI tool in the text goes back, and in the name of the branch it stops', async (t) => {
  const box = copyOnGitHub(t);
  approve(box, 'sum', CODE, { message: MESSAGE.replace('Players', 'Claude Code') });
  const { again, advice } = await handOver(box.repo, 'sum');
  assert.equal(again, 'code');
  assert.match(advice, /names an AI tool/);
  approve(box, 'codex-fix', CODE);
  await assert.rejects(handOver(box.repo, 'codex-fix'), /branch name codex-fix/);
  assert.equal(box.onOrigin('for-each-ref', '--format=%(refname)'), 'refs/heads/main');
});

test('a change of the environment is stopped before the user is asked to approve it', (t) => {
  const { repo: repository, commit: mainCommit } = activeCopy(t);
  const facts = { repository, mainCommit, lock: { tests: [] }, isCopy: true };
  assert.throws(() => stopGuardedFiles({ ...facts, changes: ['checks/settings.json'] }), /local environment/);
});

test('a local setup says why it does not check open pull requests again', async (t) => {
  await assert.rejects(recheckAll(activeCopy(t).repo, {}), /one at a time/);
});

test('the text is judged before anybody pays for a review', async (t) => {
  const box = copyOnGitHub(t);
  const { repo: repository } = box;
  const facts = { repository, settings: settingsFor(repository, 'full'), isCopy: true };
  const short = approve(box, 'short', CODE, { message: 'Add a sum\n' });
  await assert.rejects(demandReadyText({ ...facts, commit: short }), /What's new[\s\S]*commit --amend/);
  await demandReadyText({ ...facts, commit: short, isCopy: false });
  await demandReadyText({ ...facts, commit: approve(box, 'whole', CODE) });
  const judge = readFileSync(join(box.folder, 'checks', 'gatekeeper', 'judge.mjs'), 'utf8');
  assert.ok(judge.indexOf('run: demandReadyText') < judge.indexOf('run: runChecks'));
});

test('a task with the name of an AI tool is refused before it starts', async (t) => {
  const { repo: repository } = copyOnGitHub(t);
  const given = { name: 'codex-fix', task: 'Add a sum', approval: 'Yes' };
  const call = { method: 'tools/call', params: { name: 'build', arguments: given } };
  const { isError, content } = await answerTo(call, { repository, agents: ['codex'] });
  assert.equal(isError, true);
  assert.match(content[0].text, /names an AI tool/);
});
