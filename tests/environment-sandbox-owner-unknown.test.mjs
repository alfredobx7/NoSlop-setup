import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { Project } from '../skills/noslop-setup/templates/shared/checks/environment/project.mjs';
import { ownershipOf } from '../skills/noslop-setup/templates/shared/checks/environment/sandbox/running/ownership.mjs';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { putFirstInPath, useVariables } from './environment-dashboard.mjs';

const IS_WINDOWS = process.platform === 'win32';
const ORIGIN = 'https://example.com/team/calculator.git';

const OLD_GIT = (realGit) => `const { spawnSync } = require('node:child_process');
const { basename } = require('node:path');
if (/^git(\\.exe)?$/i.test(basename(process.argv0))) {
  const [command, ...rest] = process.argv.slice(1);
  const args = [...process.execArgv, basename(command), ...rest];
  const unknown = args.filter((arg) => arg.startsWith('--path-format='));
  process.stdout.write(unknown.map((arg) => arg + '\\n').join(''));
  const known = args.filter((arg) => !unknown.includes(arg));
  process.exit(spawnSync(${JSON.stringify(realGit)}, known, { stdio: 'inherit' }).status ?? 1);
}
`;

function temporaryFolder(t) {
  const folder = fs.realpathSync.native(fs.mkdtempSync(join(tmpdir(), 'noslop-unknown-')));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  return folder;
}

const git = (folder, ...args) => execFileSync('git', ['-C', folder, ...args], { stdio: 'pipe' });

function repository(folder, origin) {
  fs.mkdirSync(folder, { recursive: true });
  git(folder, 'init', '--quiet');
  git(folder, '-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'x');
  if (origin) git(folder, 'remote', 'add', 'origin', origin);
  return folder;
}

function addWorktree(project, folder, branch) {
  git(project, 'worktree', 'add', '-q', '-b', branch, folder);
  return folder;
}

function putOldGitFirstInPath(t) {
  const realGit = process.env.PATH.split(delimiter)
    .map((folder) => join(folder, IS_WINDOWS ? 'git.exe' : 'git'))
    .find((file) => fs.existsSync(file));
  const programs = temporaryFolder(t);
  const preload = join(programs, 'old-git.cjs');
  fs.writeFileSync(preload, OLD_GIT(realGit));
  if (IS_WINDOWS) {
    fs.copyFileSync(process.execPath, join(programs, 'git.exe'));
  } else {
    fs.symlinkSync(process.execPath, join(programs, 'git'));
  }
  putFirstInPath(t, programs);
  useVariables(t, { NODE_OPTIONS: `--require ${JSON.stringify(preload)}` });
}

async function assertOwners(folder, table) {
  const isOfProject = ownershipOf(new Project(new Repository(folder)));
  const answers = await Promise.all(table.map(async ([name, , place]) => [name, await isOfProject(place)]));
  assert.deepEqual(Object.fromEntries(answers), Object.fromEntries(table.map(([name, isOurs]) => [name, isOurs])));
}

test('with a git older than 2.31 the owner is unknown, so no git folder is ours', async (t) => {
  const outside = temporaryFolder(t);
  const folder = repository(join(outside, 'project'), ORIGIN);
  const table = [
    ['project', false, folder],
    ['worktree', false, addWorktree(folder, join(outside, 'worktree'), 'side')],
    ['stranger', false, repository(join(outside, 'stranger'), 'https://example.com/team/alien.git')],
    ['stranger-without-origin', false, repository(join(outside, 'lonely'))],
  ];
  putOldGitFirstInPath(t);
  const answer = new Repository(folder).git('rev-parse', '--path-format=absolute', '--git-common-dir');
  assert.equal(answer, '--path-format=absolute\n.git');
  await assertOwners(folder, table);
});

test('a gone folder at or under a worktree that git still names is ours', async (t) => {
  const outside = temporaryFolder(t);
  const folder = repository(join(outside, 'project'));
  const gone = addWorktree(folder, join(outside, 'gone-worktree'), 'gone');
  const deep = addWorktree(folder, join(outside, 'parent', 'deep-worktree'), 'deep');
  const removed = addWorktree(folder, join(outside, 'removed-worktree'), 'removed');
  git(folder, 'worktree', 'remove', removed);
  for (const path of [gone, join(outside, 'parent')]) fs.rmSync(path, { recursive: true });
  await assertOwners(folder, [
    ['worktree', true, gone],
    ['under-worktree', true, join(gone, 'src', 'api')],
    ['worktree-with-gone-parent', true, deep],
    ['above-worktree', false, join(outside, 'parent')],
    ['beside-worktree', false, join(outside, 'parent', 'other')],
    ['name-only-starts-alike', false, `${gone}-old`],
    ['worktree-no-longer-named', false, removed],
    ['other-gone-folder', false, join(outside, 'nothing')],
  ]);
});

for (const origin of [ORIGIN, undefined]) {
  test(`a gone folder in a nested repository is not ours, ${origin ? 'with' : 'without'} an origin`, async (t) => {
    const folder = repository(join(temporaryFolder(t), 'project'), origin);
    const clone = repository(join(folder, 'clone'), 'https://example.com/team/alien.git');
    const nested = repository(join(folder, 'nested'));
    await assertOwners(folder, [
      ['gone-in-project', true, join(folder, 'gone')],
      ['gone-in-clone', false, join(clone, 'gone')],
      ['gone-deep-in-clone', false, join(clone, 'gone', 'deeper')],
      ['gone-in-repository', false, join(nested, 'gone')],
    ]);
  });
}
