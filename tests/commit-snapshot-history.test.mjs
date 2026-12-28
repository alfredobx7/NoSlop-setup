import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  assertCommitted,
  assertStopped,
  CLEAN,
  DEBUGGER,
  installPackages,
  LOOSE_BIOME,
  snapshotProject,
} from './commit-snapshot-project.mjs';

const CHANGED = CLEAN.replace('1', '2');

function commitUnchecked(p, file, text) {
  p.stage(file, text);
  p.git('commit', '--quiet', '--no-verify', '-m', `Change ${file}`);
}

test('a conflict in the index is stopped with a clear message', (t) => {
  const p = snapshotProject(t);
  p.git('switch', '--quiet', '-c', 'other');
  commitUnchecked(p, 'src/value.js', CHANGED);
  p.git('switch', '--quiet', 'topic');
  commitUnchecked(p, 'src/value.js', CLEAN.replace('1', '3'));
  assert.notEqual(p.tryGit(['merge', 'other']).status, 0);
  const result = p.hook();
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /conflict/i);
  assert.doesNotMatch(result.output, /^\s+at /m);
});

test('the first commit of a repository is judged by what is staged', (t) => {
  const p = snapshotProject(t, { hasStart: false });
  p.git('add', '--all');
  p.stage('src/value.js', DEBUGGER);
  p.write('src/value.js', CLEAN);
  assertStopped(p.attempt(), /noDebugger/);
  p.git('add', 'src/value.js');
  assertCommitted(p.attempt());
});

function mergeUnderLooseFolder(t, text) {
  const p = snapshotProject(t, { without: ['biome.json'] });
  p.git('switch', '--quiet', '-c', 'other');
  commitUnchecked(p, 'src/other.js', text);
  p.git('switch', '--quiet', 'topic');
  p.write('biome.json', LOOSE_BIOME);
  return p.attempt(['merge', '--no-ff', '-m', 'Merge', 'other']);
}

test('a merge commit with an error is stopped, whatever the folder allows', (t) => {
  assertStopped(mergeUnderLooseFolder(t, DEBUGGER), /noDebugger/);
});

test('a merge commit without an error goes through', (t) => {
  assertCommitted(mergeUnderLooseFolder(t, CHANGED));
});

test('a worktree is judged by its own index', (t) => {
  const p = snapshotProject(t);
  const parent = mkdtempSync(join(tmpdir(), 'noslop-worktree-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const folder = join(parent, 'tree');
  p.git('worktree', 'add', '--quiet', '-b', 'second', folder);
  installPackages(folder);
  const inTree = (...args) => p.tryGit(['-C', folder, ...args]);
  p.write(join('.git', 'error.js'), DEBUGGER);
  inTree('mv', 'src/value.js', 'src/moved.js');
  const blob = p.git('hash-object', '-w', '.git/error.js');
  inTree('update-index', '--cacheinfo', `100644,${blob},src/moved.js`);
  const stopped = inTree('commit', '-m', 'Error');
  assert.equal(stopped.status, 1, stopped.output);
  assert.match(stopped.output, /noDebugger/);
  inTree('add', 'src/moved.js');
  const committed = inTree('commit', '-m', 'Clean');
  assert.equal(committed.status, 0, committed.output);
});

test('deletions, renames and names with spaces and other letters are judged as staged', (t) => {
  const name = 'src/två ord é.js';
  const p = snapshotProject(t, { files: { 'src/gone.js': CLEAN } });
  p.git('rm', '--quiet', 'src/gone.js');
  p.git('mv', 'src/value.js', name);
  p.stage(name, DEBUGGER);
  p.write(name, CLEAN);
  p.write('src/gone.js', DEBUGGER);
  assertStopped(p.attempt(), /noDebugger/);
  p.git('add', '--', name);
  assertCommitted(p.attempt());
  const files = p.git('-c', 'core.quotePath=false', 'ls-tree', '-r', '--name-only', 'HEAD').split('\n');
  assert.deepEqual(
    files.filter((file) => file.startsWith('src/')),
    [name],
  );
  assert.equal(p.read('src/gone.js'), DEBUGGER);
});
