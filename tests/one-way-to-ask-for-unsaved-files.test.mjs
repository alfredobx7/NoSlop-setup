import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { createProject } from './temporary-project.mjs';

const PACKAGE = dirname(createRequire(import.meta.url).resolve('@ast-grep/cli/package.json'));
const AST_GREP = join(PACKAGE, process.platform === 'win32' ? 'ast-grep.exe' : 'ast-grep');
const RULE = readFileSync(new URL('../checks/rules/one-way-to-ask-for-unsaved-files.yml', import.meta.url), 'utf8');
const FOLDER = 'skills/noslop-setup/scripts';

function isStopped(t, file, line) {
  const project = createProject(t, { 'sgconfig.yml': 'ruleDirs: [rules]\n', 'rules/rule.yml': RULE, [file]: line });
  const { status, stdout, stderr } = spawnSync(AST_GREP, ['scan'], { cwd: project.folder, encoding: 'utf8' });
  assert.ok([0, 1].includes(status), stderr);
  assert.equal(stdout.includes('unsavedFiles()'), status === 1, stdout);
  return status === 1;
}

test('every way to ask git for unsaved files is stopped', (t) => {
  for (const line of [
    "repository.git('status', '--porcelain');",
    "source.tryGit('status');",
    "repository.rawGit({}, 'status', '-z');",
    'git("status", "--short");',
    "git('-c', 'core.quotePath=false', 'status');",
    "execFileSync('git', ['status', '--porcelain=v2']);",
    "const ASK = ['status', '--porcelain'];",
    'git(`status`);',
    "spawnSync('git', ['-C', folder, 'status']);",
  ])
    assert.equal(isStopped(t, `${FOLDER}/new.mjs`, `${line}\n`), true, line);
  assert.equal(isStopped(t, 'installer/new.mjs', "git('status');\n"), true);
});

test('the helper itself and other uses of the words are allowed', (t) => {
  for (const line of [
    "const TREES = ['worktree', 'list', '--porcelain'];",
    "flow('status');",
    "const isKnown = ['start', 'status', 'done'].includes(command);",
    'const { status } = answer;',
    "const place = { role: 'status' };",
    'unsavedFiles(repository);',
  ])
    assert.equal(isStopped(t, `${FOLDER}/new.mjs`, `${line}\n`), false, line);
  assert.equal(isStopped(t, 'checks/unsaved-files.mjs', "repository.rawGit({}, 'status', '-z');\n"), false);
});
