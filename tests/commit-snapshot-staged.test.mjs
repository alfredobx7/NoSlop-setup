import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertCommitted,
  assertStopped,
  CLEAN,
  DEBUGGER,
  duringSecretSearch,
  ONLY_POSIX,
  SECRET,
  snapshotProject,
} from './commit-snapshot-project.mjs';

const MIDDLE = [...'abcdefghi'].map((name) => `export const ${name} = 0;\n`).join('');
const lines = (first, last) => `export const first = '${first}';\n${MIDDLE}export const last = '${last}';\n`;

function partlyStaged(t, staged, rest) {
  const p = snapshotProject(t, { files: { 'src/parts.js': lines('1', '1') } });
  p.write('src/parts.js', lines(staged, rest));
  const added = p.tryGit(['add', '--patch', '--', 'src/parts.js'], 'y\nn\n');
  assert.equal(added.status, 0, added.output);
  p.write('notes.txt', 'untracked\n');
  return p;
}

test('git add -p commits the staged part and leaves the rest in the folder', (t) => {
  const p = partlyStaged(t, '2', 'STAGED_TEST_MARKER');
  assertCommitted(p.attempt());
  assert.equal(p.git('show', 'HEAD:src/parts.js'), lines('2', '1').trim());
  assert.equal(p.read('src/parts.js'), lines('2', 'STAGED_TEST_MARKER'));
  assert.equal(p.read('notes.txt'), 'untracked\n');
});

test('a staged error is stopped although the folder has the correction, and nothing is changed', (t) => {
  const p = snapshotProject(t);
  p.stage('src/value.js', DEBUGGER);
  p.write('src/value.js', CLEAN);
  p.write('notes.txt', 'untracked\n');
  const before = p.state();
  assertStopped(p.attempt(), /noDebugger/);
  assert.deepEqual(p.state(), before);
  assert.equal(p.read('src/value.js'), CLEAN);
});

test('git commit with one path judges only what that commit gets', (t) => {
  const p = snapshotProject(t, { files: { 'src/other.js': CLEAN } });
  p.stage('src/other.js', SECRET);
  p.write('src/value.js', CLEAN.replace('1', '2'));
  assertCommitted(p.attempt(['commit', '--quiet', '-m', 'One', '--', 'src/value.js']));
  assert.equal(p.git('show', 'HEAD:src/other.js'), CLEAN.trim());
});

test('a change of the index during the check stops the commit', { skip: ONLY_POSIX }, (t) => {
  const p = snapshotProject(t);
  p.stage('src/value.js', CLEAN.replace('1', '2'));
  p.write('.git/later.js', SECRET);
  const variables = duringSecretSearch(t, p, 'cp .git/later.js src/value.js && git add src/value.js');
  const result = p.hook(variables);
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /changed/i);
});

test('a check by hand still reads new working files and gives no receipt', (t) => {
  const p = snapshotProject(t);
  p.write('src/new.js', DEBUGGER);
  const red = p.runCheck('check.mjs', {}, '--fast');
  assert.equal(red.status, 1, red.output);
  assert.match(red.output, /noDebugger/);
  p.write('src/new.js', CLEAN);
  const green = p.runCheck('check.mjs', {}, '--fast');
  assert.equal(green.status, 0, green.output);
  assert.notEqual(p.runCheck('check.mjs', {}, '--verify').status, 0);
});
