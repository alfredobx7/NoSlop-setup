import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import {
  assertCommitted,
  assertStopped,
  CLEAN,
  DEBUGGER,
  linkFolder,
  settings,
  snapshotProject,
} from './commit-snapshot-project.mjs';

const CHANGED = CLEAN.replace('1', '2');

test('files in a Python environment can be read, and are not harmed', (t) => {
  const rules = '.venv/share/rules.json';
  const p = snapshotProject(t, {
    files: { '.gitignore': 'node_modules\n.venv\n', 'biome.json': JSON.stringify({ extends: [`./${rules}`] }) },
  });
  p.write(rules, '{}');
  p.stage('src/value.js', DEBUGGER);
  assertStopped(p.attempt(), /noDebugger/);
  p.stage('src/value.js', CHANGED);
  assertCommitted(p.attempt());
  assert.equal(p.read(rules), '{}');
});

test('packages installed above the project are found', (t) => {
  const p = snapshotProject(t, {
    files: {
      '.gitignore': 'node_modules\ninner\n',
      'biome.json': JSON.stringify({ extends: ['shared/biome'] }),
      'packages/shared/package.json': JSON.stringify({ name: 'shared', exports: { './biome': './rules.json' } }),
      'packages/shared/rules.json': '{}',
    },
  });
  linkFolder(join(p.folder, 'packages/shared'), join(p.folder, 'node_modules/shared'));
  p.git('worktree', 'add', '--quiet', '-b', 'inner', 'inner');
  const commitInside = (text) => {
    p.write('inner/src/value.js', text);
    p.git('-C', 'inner', 'add', 'src/value.js');
    return p.tryGit(['-C', 'inner', 'commit', '--quiet', '-m', 'Inside']);
  };
  assertStopped(commitInside(DEBUGGER), /noDebugger/);
  const passed = commitInside(CHANGED);
  assert.equal(passed.status, 0, passed.output);
});

test('a program that git runs from the folder is never called unused', (t) => {
  const program = 'checks/helper.mjs';
  const p = snapshotProject(t, { files: { [program]: CLEAN, 'checks/settings.json': settings() } });
  p.write(program, CHANGED);
  p.write('sgconfig.yml', 'ruleDirs: []\n');
  p.stage('src/value.js', CHANGED);
  const result = p.attempt();
  assertCommitted(result);
  assert.match(result.output, /did not use[^\n]*sgconfig\.yml/);
  assert.doesNotMatch(result.output, /did not use[^\n]*helper\.mjs/);
  assert.match(result.output, /from the folder, not from the commit: checks\/helper\.mjs/);
});
