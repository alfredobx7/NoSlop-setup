import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';
import { describe } from '../skills/noslop-setup/scripts/builds/describe.mjs';
import { makePackageList } from '../skills/noslop-setup/scripts/builds/package-list.mjs';
import { packagesStep } from '../skills/noslop-setup/scripts/builds/packages.mjs';
import { readBuild, saveBuild } from '../skills/noslop-setup/scripts/builds/records.mjs';
import { answerTo } from '../skills/noslop-setup/scripts/builds/tools.mjs';
import { approveFiles } from '../skills/noslop-setup/templates/shared/checks/gatekeeper/approve-files.mjs';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { MESSAGE } from './approved-work-fixture.mjs';
import { agentRuns, reviewScene } from './gatekeeper-reviewer-scene.mjs';
import { assertRefused } from './gatekeeper-scene.mjs';
import { createProject } from './temporary-project.mjs';

const NEEDS_SH = { skip: process.platform === 'win32' && 'The commands are for the sh of the container' };
const FAKE_MANAGER = `#!/usr/bin/env node
const fs = require('fs');
const args = process.argv.slice(2).filter((arg) => arg !== 'pnpm');
if (args[0] === '--version') { console.log(JSON.parse(fs.readFileSync('package.json')).packageManager?.split('@')[1] ?? '12.0.0'); process.exit(0); }
console.log('Progress on stdout');
if (args[0] === 'pkg') {
  const list = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  fs.writeFileSync('package.json', JSON.stringify({ ...list, packageManager: args[2].split('=')[1] }));
  process.exit(0);
}
if (args.includes('missing')) { console.error('No such package'); process.exit(1); }
const list = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const kind = { '--save-prod': 'dependencies', '--save-dev': 'devDependencies' }[args[1]];
for (const name of args[0] === 'add' ? args.slice(2).filter((arg) => !arg.startsWith('-')) : []) list[kind] = { ...list[kind], [name]: '1.0.0' };
fs.writeFileSync('package.json', JSON.stringify(list, null, 2) + '\\n');
fs.writeFileSync(args.includes('--package-lock-only') ? 'package-lock.json' : 'pnpm-lock.yaml', 'made in ' + process.cwd().split('/').pop() + ' with ' + list.packageManager + '\\n');
fs.writeFileSync('another-file', 'never sent back');
`;

function container(t) {
  const programs = mkdtempSync(join(tmpdir(), 'noslop-managers-'));
  t.after(() => rmSync(programs, { recursive: true, force: true }));
  for (const name of ['corepack', 'npm']) {
    writeFileSync(join(programs, name), FAKE_MANAGER);
    chmodSync(join(programs, name), 0o755);
  }
  const starts = [];
  const start = async (_program, args, { input }) => {
    starts.push(args);
    if (args[0] === 'rm') return {};
    const { status, stdout, stderr } = spawnSync('sh', ['-c', args.at(-1)], {
      input: Buffer.concat([...input]),
      env: { PATH: `${programs}${delimiter}${process.env.PATH}` },
    });
    return { exitCode: status, stdout: stdout.toString(), stderr: stderr.toString() };
  };
  return { start, starts };
}

async function made(t, files, request) {
  const project = createProject(t);
  for (const [file, text] of Object.entries(files)) project.write(file, text);
  project.git('add', '--all');
  project.git('commit', '--quiet', '--allow-empty', '-m', 'Start');
  const repository = new Repository(project.folder);
  const { start, starts } = container(t);
  const given = { mainCommit: repository.commitOf('HEAD'), program: 'docker', request };
  const changes = await makePackageList(repository, given, start);
  const text = (id) => repository.gitBytes(10_000, 'cat-file', 'blob', id).toString();
  return { starts, files: Object.fromEntries(changes.map(({ file, after }) => [file, text(after.id)])) };
}

test('a new project gets its whole package list from a closed container', NEEDS_SH, async (t) => {
  const request = { add: ['react'], dev: ['vitest'], scripts: { test: 'vitest run' } };
  const { files, starts } = await made(t, { '.gitignore': 'notes\n' }, request);
  assert.deepEqual(JSON.parse(files['package.json']), {
    private: true,
    type: 'module',
    scripts: { test: 'vitest run' },
    dependencies: { react: '1.0.0' },
    devDependencies: { vitest: '1.0.0' },
    packageManager: 'pnpm@12.0.0',
  });
  assert.equal(files['pnpm-lock.yaml'], 'made in project with pnpm@12.0.0\n');
  assert.equal(files['.gitignore'], 'notes\nnode_modules/\n.env\ndist/\n');
  assert.deepEqual(Object.keys(files).sort(), ['.gitignore', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']);
  const [args, removed] = starts;
  assert.ok(args.includes(`--name=${removed.at(-1)}`));
  assert.deepEqual(removed.slice(0, 2), ['rm', '--force']);
  for (const limit of ['--cap-drop=ALL', '--security-opt=no-new-privileges', '--user=1000:1000']) {
    assert.ok(args.includes(limit), limit);
  }
  assert.equal(
    args.some((arg) => /^(-v|--volume|--mount|-e|--env|--privileged)/.test(arg)),
    false,
  );
  assert.match(args.at(-1), /--ignore-scripts --config\.minimumReleaseAge=1440/);
});

test('a project with npm keeps npm, its own values and its .gitignore', NEEDS_SH, async (t) => {
  const own = { name: 'game', dependencies: { left: '1.0.0', right: '1.0.0' } };
  const start = { 'package.json': JSON.stringify(own), 'package-lock.json': '{}\n' };
  const { files } = await made(t, start, { add: ['react'], remove: ['left'] });
  assert.deepEqual(JSON.parse(files['package.json']), {
    name: 'game',
    dependencies: { right: '1.0.0', react: '1.0.0' },
  });
  assert.equal(files['package-lock.json'], 'made in project with undefined\n');
  assert.deepEqual(Object.keys(files).sort(), ['package-lock.json', 'package.json']);
});

test('a package that does not exist stops with the answer of the package manager', NEEDS_SH, async (t) => {
  await assert.rejects(() => made(t, {}, { add: ['missing'], dev: ['vitest'] }), /nothing was changed[\s\S]*No such/);
});

test('a pnpm that cannot leave out new versions is stopped', NEEDS_SH, async (t) => {
  const list = (version) => ({ 'package.json': `{"packageManager":"pnpm@${version}"}` });
  await assert.rejects(() => made(t, list('10.15.1'), { add: ['react'] }), /less than a day old/);
  await assert.rejects(() => made(t, list('9.20.0'), { add: ['react'] }), /less than a day old/);
  assert.ok((await made(t, list('10.16.0'), { add: ['react'] })).files['package.json']);
});

for (const [name, mode] of [
  ['patches/..\\..\\escaped.cmd', '100644'],
  ['patches/link', '120000'],
]) {
  test(`a list on main that is not an ordinary file is never written here: ${name}`, async (t) => {
    const project = createProject(t, { 'README.md': 'Hello\n' });
    project.commit('Start');
    const repository = new Repository(project.folder);
    const id = repository.gitWithInput('text', 'hash-object', '-w', '--stdin');
    const inside = repository.gitWithInput(`${mode} blob ${id}\t${name.split('/')[1]}\0`, 'mktree', '-z');
    const tree = repository.gitWithInput(`040000 tree ${inside}\tpatches\0`, 'mktree', '-z');
    const mainCommit = repository.git('commit-tree', tree, '-m', 'Strange');
    const given = { mainCommit, program: 'docker', request: { add: ['react'] } };
    await assert.rejects(
      () => makePackageList(repository, given, () => assert.fail('Started')),
      /not an ordinary file/,
    );
  });
}

test('another package manager and a package that is not there are told', async (t) => {
  await assert.rejects(() => made(t, { 'yarn.lock': '' }, { add: ['react'] }), /yarn\.lock.*only knows pnpm and npm/);
  await assert.rejects(() => made(t, { 'package.json': '{}' }, { remove: ['react'] }), /react is not in package\.json/);
});

for (const [name, answer] of [
  ['another file', { 'package.json': '{}', 'checks/check.mjs': '' }],
  ['no package list', {}],
  ['something else than text', { 'package.json': '{}', 'pnpm-lock.yaml': 7 }],
]) {
  test(`an answer with ${name} is never used`, async (t) => {
    const project = createProject(t, { 'README.md': 'Hello\n' });
    project.commit('Start');
    const repository = new Repository(project.folder);
    const given = { mainCommit: repository.commitOf('HEAD'), program: 'docker', request: { add: ['react'] } };
    const start = async () => ({ exitCode: 0, stderr: '', stdout: `--- noslop answer ---\n${JSON.stringify(answer)}` });
    await assert.rejects(() => makePackageList(repository, given, start), /cannot be used/);
  });
}

function projectIn(t, settings = { sandbox: { program: 'docker' } }) {
  const scene = reviewScene(t);
  scene.git('project', ['pull', '--quiet']);
  scene.git('project', ['config', 'user.name', 'Tester']);
  scene.git('project', ['config', 'user.email', 'tester@example.com']);
  const repository = new Repository(scene.at('project'));
  let times = 0;
  const make = async () => {
    times += 1;
    const id = repository.gitWithInput(`{"private":true,"made":${times}}\n`, 'hash-object', '-w', '--stdin');
    return [{ file: 'package.json', after: { mode: '100644', id } }];
  };
  const step = async (build) => {
    const end = await packagesStep(repository, { make, settings })(build, (more) => Object.assign(build, more));
    return Object.assign(build, end);
  };
  return { scene, repository, step, timesMade: () => times };
}

const BUILD = { name: 'packages', task: MESSAGE, packages: { add: ['react'] }, isHandIn: true };

test('the user approves the list, and the same list is then judged and reviewed', async (t) => {
  const { scene, repository, step, timesMade } = projectIn(t);
  const judge = () => scene.start('judge.mjs', ['packages', '--local']);
  const first = await step({ ...BUILD });
  assertRefused(judge(), /approve-files\.mjs packages/, 3);
  assert.equal(agentRuns(scene).length, 0);
  await approveFiles({ repository, task: 'packages' }, { ask: async () => 'yes', show: () => {} });
  const second = await step({ ...BUILD, made: first.made });
  assert.equal(second.commit, first.commit);
  assert.equal(timesMade(), 1);
  const { status, output } = judge();
  assert.equal(status, 0, output);
  assert.equal(agentRuns(scene).length, 1);
  assert.equal(repository.commitOf('refs/heads/packages'), first.commit);
});

test('other packages or a newer main give a new list', async (t) => {
  const { scene, step, timesMade } = projectIn(t);
  const { made: known } = await step({ ...BUILD });
  await step({ ...BUILD, made: known, packages: { add: ['vue'] } });
  assert.equal(timesMade(), 2);
  scene.commit('origin', { 'new.txt': 'new\n' });
  await step({ ...BUILD, made: known });
  assert.equal(timesMade(), 3);
});

test('without a sandbox no list is made', async (t) => {
  const { step, timesMade } = projectIn(t, {});
  await assert.rejects(() => step({ ...BUILD }), /closed container/);
  assert.equal(timesMade(), 0);
});

test('the tool takes only names from the public list, and only what the user has approved', async (t) => {
  const { repository } = projectIn(t);
  const ran = [];
  const run = async (name) => {
    ran.push(name);
    saveBuild(repository, { ...readBuild(repository, name), state: 'done', result: 'Ready' });
  };
  const context = { repository, agents: ['claude'], run, start: async () => {} };
  const given = { name: 'packages', message: MESSAGE, approval: 'Yes, add it', add: ['react@^19.1.0', '@types/node'] };
  const call = async (more) => {
    const params = { name: 'packages', arguments: { ...given, ...more } };
    const { content, isError } = await answerTo({ method: 'tools/call', params }, context);
    return { text: content[0].text, isError };
  };
  for (const wrong of [
    'https://example.com/a.tgz',
    'git+ssh://host/a',
    'file:../a',
    'a@npm:b',
    '../a',
    '--registry=x',
    "a';run;'",
    'a b',
    'a\n',
    '',
    7,
  ]) {
    const { text, isError } = await call({ add: [wrong] });
    assert.equal(isError, true, String(wrong));
    assert.match(text, /names of packages from the public list/);
  }
  for (const [more, words] of [
    [{ add: 'react' }, /names of packages/],
    [{ add: [] }, /name the packages/],
    [{ scripts: { test: 'a\nb' } }, /one command on one line/],
    [{ approval: undefined }, /has not approved/],
    [{ name: 'main' }, /protected branch/],
  ]) {
    assert.match((await call(more)).text, words);
  }
  assert.deepEqual(ran, []);
  assert.match((await call({})).text, /Finished/);
  assert.deepEqual(ran, ['packages']);
  assert.deepEqual(readBuild(repository, 'packages').packages.add, given.add);
  assert.match(describe({ ...BUILD, state: 'stopped' }), /call packages again/);
});
