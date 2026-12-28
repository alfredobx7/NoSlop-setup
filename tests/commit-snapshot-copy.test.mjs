import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import {
  assertCommitted,
  assertStopped,
  CLEAN,
  DEBUGGER,
  LOOSE_BIOME,
  linkFolder,
  settings,
  snapshotProject,
} from './commit-snapshot-project.mjs';

const CHANGED = CLEAN.replace('1', '2');

test('attributes that are only in the folder do not change what is judged', (t) => {
  const p = snapshotProject(t);
  p.stage('src/value.js', DEBUGGER);
  p.write('src/value.js', CLEAN);
  p.write('.gitattributes', '*.js working-tree-encoding=UTF-16LE\n');
  assertStopped(p.attempt(), /noDebugger/);
  p.write('.git/changed.js', CHANGED);
  p.git(
    'update-index',
    '--cacheinfo',
    `100644,${p.git('hash-object', '-w', '--no-filters', '.git/changed.js')},src/value.js`,
  );
  assertCommitted(p.attempt());
});

const SHARED = 'packages/shared/rules.json';
const INSTALLED = 'node_modules/plain/index.js';

function workspace(t) {
  const p = snapshotProject(t, {
    files: {
      'biome.json': JSON.stringify({ extends: ['shared/biome'] }),
      'packages/shared/package.json': JSON.stringify({ name: 'shared', exports: { './biome': './rules.json' } }),
      [SHARED]: '{}',
    },
  });
  linkFolder(join(p.folder, 'packages/shared'), join(p.folder, 'node_modules/shared'));
  p.write(INSTALLED, 'installed\n');
  return p;
}

test('a package of the project is read from the commit, and no package is harmed', (t) => {
  const p = workspace(t);
  p.write(SHARED, LOOSE_BIOME);
  p.stage('src/value.js', DEBUGGER);
  assertStopped(p.attempt(), /noDebugger/);
  p.stage('src/value.js', CHANGED);
  assertCommitted(p.attempt());
  assert.equal(p.read(SHARED), LOOSE_BIOME);
  assert.equal(p.read(INSTALLED), 'installed\n');
  assert.ok(p.exists('node_modules/shared/package.json'));
  assert.ok(p.exists('node_modules/@biomejs/biome/package.json'));
});

test('files named in alsoCopy are brought along', (t) => {
  const p = snapshotProject(t, {
    files: {
      '.gitignore': 'node_modules\nlocal\n',
      'biome.json': JSON.stringify({ extends: ['./local/rules.json'] }),
      'checks/settings.json': settings({ alsoCopy: ['local/rules.json'] }),
    },
  });
  p.write('local/rules.json', '{}');
  p.stage('src/value.js', DEBUGGER);
  p.write('src/value.js', CLEAN);
  assertStopped(p.attempt(), /noDebugger/);
  p.stage('src/value.js', CHANGED);
  assertCommitted(p.attempt());
  assert.equal(p.read('local/rules.json'), '{}');
});

test('findings of old code are not counted as new', (t) => {
  const p = snapshotProject(t, { files: { 'src/old.js': DEBUGGER } });
  p.write('biome.json', LOOSE_BIOME);
  p.stage('src/value.js', CHANGED);
  assertCommitted(p.attempt());
  p.stage('src/value.js', DEBUGGER);
  assertStopped(p.attempt(), /noDebugger/);
});
