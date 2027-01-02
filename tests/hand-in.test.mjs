import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { runChain } from '../skills/noslop-setup/scripts/builds/chain.mjs';
import { collect } from '../skills/noslop-setup/scripts/builds/collect.mjs';
import { describe } from '../skills/noslop-setup/scripts/builds/describe.mjs';
import { addToQueue, waitingTasks } from '../skills/noslop-setup/scripts/builds/queue.mjs';
import { readBuild, saveBuild } from '../skills/noslop-setup/scripts/builds/records.mjs';
import { answerTo } from '../skills/noslop-setup/scripts/builds/tools.mjs';
import { claimTurn } from '../skills/noslop-setup/scripts/builds/turn.mjs';
import { codeOnly } from '../skills/noslop-setup/scripts/hand-over/code-only.mjs';
import { activeBase } from '../skills/noslop-setup/templates/shared/checks/agents/activation.mjs';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { readReceipt } from '../skills/noslop-setup/templates/shared/checks/receipt.mjs';
import { copyOnGitHub, MESSAGE } from './approved-work-fixture.mjs';
import { agentRuns, reviewScene } from './gatekeeper-reviewer-scene.mjs';
import { assertRefused, TASK } from './gatekeeper-scene.mjs';

function projectWith(t, files, given) {
  const scene = reviewScene(t, given);
  scene.git('project', ['pull', '--quiet']);
  scene.git('project', ['config', 'user.name', 'Tester']);
  scene.git('project', ['config', 'user.email', 'tester@example.com']);
  for (const [file, text] of Object.entries(files)) scene.write(`project/${file}`, text);
  return { scene, repository: new Repository(scene.at('project')) };
}

const handed = async ({ repository }, files, name = 'words') => {
  await collect(repository, { name, files, message: MESSAGE });
  return repository.commitOf(`refs/noslop/hand-in/${name}`);
};

function statesOf(repository, commit) {
  const { checks } = readReceipt(repository, repository.treeOf(commit));
  const wanted = checks.filter(({ name }) => ['Own check', 'Tests'].includes(name));
  return Object.fromEntries(wanted.map(({ name, state }) => [name, state]));
}

const judge = (scene, name = 'words') => scene.start('judge.mjs', [name, '--local']);

test('text goes out with the quick checks, without tests and without a reviewer', async (t) => {
  const given = projectWith(t, { 'README.md': 'Hello\r\n', 'docs/help.md': 'Help\n' });
  const { scene, repository } = given;
  const commit = await handed(given, ['README.md', 'docs/help.md']);
  const { status, output } = judge(scene);
  assert.equal(status, 0, output);
  assert.match(output, /only ordinary text|Nothing was pushed/);
  assert.equal(repository.commitOf('refs/heads/words'), commit);
  assert.equal(repository.rawGit({}, 'show', `${commit}:README.md`), 'Hello\n');
  assert.equal(agentRuns(scene).length, 0);
  assert.deepEqual(statesOf(repository, commit), { 'Own check': 'passed', Tests: 'skipped' });
});

for (const [name, hide] of [
  ['that is on main already', (git) => git('push', '--quiet', 'origin', 'HEAD:main')],
  ['on a base that was moved', (git) => git('update-ref', 'refs/remotes/origin/main', 'HEAD^')],
]) {
  test(`a check without the gatekeeper runs every test, also for text ${name}`, async (t) => {
    const { scene, repository } = projectWith(t, { 'code.mjs': 'export const answer = 2;\n' });
    const git = (...args) => scene.git('project', args);
    git('commit', '--quiet', '--all', '--message', 'Code');
    scene.write('project/README.md', 'Hello\n');
    git('add', 'README.md');
    git('commit', '--quiet', '--message', 'Text');
    scene.git('origin', ['config', 'receive.denyCurrentBranch', 'ignore']);
    hide(git);
    const { status, output } = scene.start('../check.mjs', []);
    assert.equal(status, 0, output);
    assert.equal(statesOf(repository, 'HEAD').Tests, 'passed');
  });
}

test('one file of code makes every test run, and the reviewer is asked', async (t) => {
  const given = projectWith(t, { 'README.md': 'Hello\n', 'code.mjs': 'export const answer = 2;\n' });
  const commit = await handed(given, ['README.md', 'code.mjs']);
  const { status, output } = judge(given.scene);
  assert.equal(status, 0, output);
  assert.deepEqual(statesOf(given.repository, commit), { 'Own check': 'passed', Tests: 'passed' });
  assert.equal(agentRuns(given.scene).length, 1);
});

test('code that the reviewer refuses never gets a branch', async (t) => {
  const say = 'Bad.\n## Serious\n- Bad\n## Minor\n- None\nVERDICT {word} fix\n';
  const given = projectWith(t, { 'code.mjs': 'export const answer = 2;\n' }, { say });
  await handed(given, ['code.mjs']);
  assertRefused(judge(given.scene), /reviewer found something/);
  assert.equal(given.repository.commitOf('refs/heads/words'), null);
});

test('a package list still waits for the user', async (t) => {
  const given = projectWith(t, { 'package.json': '{"private":true}\n' });
  await handed(given, ['package.json']);
  assertRefused(judge(given.scene), /approve-files\.mjs words/, 3);
  assert.equal(given.repository.commitOf('refs/heads/words'), null);
});

test('the checks themselves are never handed in', async (t) => {
  const given = projectWith(t, { 'checks/check.mjs': '\n' });
  await handed(given, ['checks/check.mjs']);
  assertRefused(judge(given.scene), /programs that judge it/);
});

test('the owner is the author, a removed file is removed, and nothing else follows', async (t) => {
  const given = projectWith(t, { 'README.md': 'Hello\n', 'other.md': 'Other\n' });
  rmSync(given.scene.at('project', 'code.mjs'));
  const commit = await handed(given, ['README.md', 'code.mjs']);
  const { repository } = given;
  assert.equal(repository.git('diff', '--name-status', `${commit}^`, commit), 'A\tREADME.md\nD\tcode.mjs');
  assert.equal(repository.git('log', '-1', '--format=%an %ce', commit), 'Tester tester@example.com');
  assert.match(repository.git('status', '--porcelain'), /\?\? README\.md/);
});

for (const [name, file, words] of [
  ['a file without a change', 'code.mjs', /no unsaved change/],
  ['a file outside the project', '../other.md', /read as something else|no unsaved change/],
  ['a secret', '.env.local', /can hold secrets/],
]) {
  test(`${name} is not handed in`, async (t) => {
    const given = projectWith(t, { '.env.local': 'KEY=1\n' });
    await assert.rejects(() => handed(given, [file]), words);
  });
}

test('a change is the same commit when it is handed in again, and a refused one is not judged twice', async (t) => {
  const given = projectWith(t, { 'code.mjs': 'export const answer = 2;\n' });
  const commit = await handed(given, ['code.mjs']);
  const again = { name: 'words', files: ['code.mjs'], message: MESSAGE, refusedCommit: commit };
  assert.equal(await handed(given, ['code.mjs']), commit);
  await assert.rejects(() => collect(given.repository, again), /refused already/);
  given.scene.write('project/code.mjs', 'export const answer = 3;\n');
  const corrected = await collect(given.repository, again);
  assert.notEqual(corrected, commit);
  assert.equal(await collect(given.repository, again), corrected);
});

test('a file with Windows lines on main keeps them', async (t) => {
  const given = projectWith(t, {});
  const { scene, repository } = given;
  scene.write('origin/.gitattributes', '* -text\n');
  scene.commit('origin', { 'lines.txt': 'one\r\ntwo\r\n' });
  scene.git('project', ['pull', '--quiet']);
  scene.write('project/lines.txt', 'one\r\n2\r\n');
  const commit = await handed(given, ['lines.txt']);
  assert.equal(repository.git('diff', '--numstat', `${commit}^`, commit), '1\t1\tlines.txt');
});

test('a folder can become a file', async (t) => {
  const given = projectWith(t, {});
  const { scene, repository } = given;
  scene.commit('origin', { 'notes/one.txt': 'one\n' });
  scene.git('project', ['pull', '--quiet']);
  rmSync(scene.at('project', 'notes'), { recursive: true });
  scene.write('project/notes', 'one\n');
  const commit = await handed(given, ['notes', 'notes/one.txt']);
  assert.equal(
    repository.git('diff', '--no-renames', '--name-status', `${commit}^`, commit),
    'A\tnotes\nD\tnotes/one.txt',
  );
});

test('a file that is newer on main is not overwritten', async (t) => {
  const given = projectWith(t, { 'code.mjs': 'export const answer = 2;\n' });
  given.scene.commit('origin', { 'code.mjs': 'export const answer = 3;\n' });
  await assert.rejects(() => handed(given, ['code.mjs']), /another version in the newest code/);
});

test('a task with locked tests cannot be replaced by files that are handed in', async (t) => {
  const given = projectWith(t, { 'README.md': 'Hello\n' });
  await assert.rejects(() => handed(given, ['README.md'], TASK), /already has locked tests/);
});

test('a refusal stops, and no agent in a sandbox takes over', async () => {
  const build = { name: 'words', isHandIn: true, state: 'judge', commit: 'abc' };
  const steps = { judge: async () => ({ again: 'code', advice: 'Too long' }), code: () => assert.fail('An agent') };
  const end = await runChain(build, steps, { save: () => {}, mostTries: 5 });
  assert.deepEqual([end.state, end.problem, end.refusedCommit], ['stopped', 'Too long', 'abc']);
  assert.match(describe(end), /hand_in again/);
});

function withGatekeeper({ repo, folder }) {
  const pin = `${folder}.active.json`;
  const { commit, approved } = JSON.parse(readFileSync(pin, 'utf8'));
  approved.records.consent.agentMode = 'gatekeeper';
  writeFileSync(pin, JSON.stringify({ commit, approved }));
  writeFileSync(join(repo.commonFolder, 'noslop', 'setup.json'), JSON.stringify(approved));
  const choices = { gatekeeper: { reviewer: { sandbox: 'judge-box' } } };
  writeFileSync(join(repo.commonFolder, 'noslop', 'settings.json'), JSON.stringify(choices));
}

test('from a copy only the files of the project are handed over', async (t) => {
  const box = copyOnGitHub(t, { 'README.md': 'Old\n' });
  writeFileSync(join(box.project.folder, 'README.md'), 'New\n');
  const guide = join(box.project.folder, 'docs', 'help.md');
  mkdirSync(dirname(guide), { recursive: true });
  writeFileSync(guide, 'Help\n');
  withGatekeeper(box);
  const commit = await handed({ repository: box.repo }, ['README.md', 'docs/help.md']);
  const { code, main } = await codeOnly(box.repo, { commit, now: activeBase(box.repo) });
  assert.equal(box.repo.git('diff', '--name-status', main, code), 'M\tREADME.md\nA\tdocs/help.md');
});

function chat(t) {
  const { repository } = projectWith(t, { 'README.md': 'Hello\n' });
  const ran = [];
  const run = async (name) => {
    ran.push(name);
    saveBuild(repository, { ...readBuild(repository, name), state: 'done', result: 'Ready' });
  };
  const context = { repository, agents: ['claude'], run, start: async () => {} };
  const call = async (name, given) => {
    const { content, isError } = await answerTo({ method: 'tools/call', params: { name, arguments: given } }, context);
    return { text: content[0].text, isError };
  };
  const given = { name: 'words', files: ['README.md'], message: MESSAGE, approval: 'Yes, send it' };
  return { repository, ran, call, given };
}

test('the tool hands in only what the user has approved, one change for each name', async (t) => {
  const { ran, call, given } = chat(t);
  for (const [missing, words] of [
    [{ approval: undefined }, /has not approved/],
    [{ files: [] }, /Name each file/],
    [{ message: ' ' }, /text of the pull request/],
    [{ name: 'main' }, /protected branch/],
    [{ name: '../words' }, /small letters/],
  ]) {
    const { text, isError } = await call('hand_in', { ...given, ...missing });
    assert.equal(isError, true);
    assert.match(text, words);
  }
  assert.deepEqual(ran, []);
  assert.match((await call('hand_in', given)).text, /Finished[\s\S]*Ready[\s\S]*- README\.md/);
  assert.deepEqual(ran, ['words']);
  assert.match((await call('hand_in', given)).text, /Use a new name/);
  assert.match((await call('build', { name: 'words', task: 'More', approval: 'Yes' })).text, /handed in/);
});

test('files that could not be handed in are stopped, and never wait in the queue', async (t) => {
  const { scene, repository } = projectWith(t, { 'README.md': 'Hello\n' });
  scene.git('project', ['remote', 'remove', 'origin']);
  const build = { name: 'words', task: MESSAGE, files: ['README.md'], isHandIn: true, state: 'collect', starts: 1 };
  saveBuild(repository, build);
  addToQueue(repository, { name: 'sum', task: 'Add a sum', agent: 'claude', approval: 'Yes', until: 1 });
  const program = '../../../../scripts/builds/run-build.mjs';
  scene.start(program, ['words']);
  assert.equal(readBuild(repository, 'words').state, 'stopped');
  assert.deepEqual(
    waitingTasks(repository).map(({ name }) => name),
    ['sum'],
  );
});

test('the same change is handed in at most five times', async (t) => {
  const { repository, ran, call, given } = chat(t);
  saveBuild(repository, { name: 'words', task: MESSAGE, isHandIn: true, state: 'stopped', starts: 5 });
  assert.match((await call('hand_in', given)).text, /Ask the user/);
  assert.deepEqual(ran, []);
});

test('older checks are told, before anything is handed in', async (t) => {
  const { repository, ran, call, given } = chat(t);
  rmSync(join(repository.folder, 'checks', 'only-text'), { recursive: true });
  assert.match((await call('hand_in', given)).text, /update the checks/);
  assert.deepEqual(ran, []);
});

test('files are not handed in while another task runs', async (t) => {
  const { repository, ran, call, given } = chat(t);
  const release = await claimTurn(repository, 'sum');
  t.after(release);
  const { text, isError } = await call('hand_in', given);
  assert.equal(isError, true);
  assert.match(text, /sum is running now/);
  assert.deepEqual(ran, []);
});
