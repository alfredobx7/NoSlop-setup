import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { duringSecretSearch, ONLY_POSIX } from './commit-snapshot-project.mjs';
import { createProject } from './temporary-project.mjs';

const settings = 'checks/settings.json';
const choice = (hooks) =>
  JSON.stringify({ hooks, base: 'main', tools: ['gitleaks'], tests: { all: 'node --test', file: ['node', '--test'] } });
const original = 'export const value = 1;\n';
const rejected = 'export const value = "STAGED_TEST_MARKER";\n';
const fixed = 'export const value = 2;\n';
const file = 'two words.mjs';

function example(t) {
  const project = createProject(t, {
    'gitleaks.toml': '[[rules]]\nid="staged-marker"\ndescription="test marker"\nregex="STAGED_TEST_MARKER"\n',
    [settings]: choice(['check-commit']),
    [file]: original,
    'other.mjs': original,
  });
  project.commit('Base');
  project.git('switch', '-c', 'topic');
  const hook = (env = {}) => project.runCheck('hooks/git-hook.mjs', env, 'pre-commit');
  return { ...project, hook };
}

test('a correction after git add must be staged before the commit can pass', (t) => {
  const p = example(t);
  p.write(file, rejected);
  p.git('add', '--', file);
  p.write(file, fixed);
  const result = p.hook();
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /staged-marker/);
  assert.match(result.output, /two words\.mjs/);
  assert.equal(p.git('show', `:${file}`), rejected.trim());
  assert.equal(p.read(file), fixed);
  p.git('add', '--', file);
  const after = p.hook();
  assert.equal(after.status, 0, after.output);
});

test('a staged deletion is committed and leaves the recreated file in the folder', (t) => {
  const p = example(t);
  p.git('rm', '--', file);
  p.write(file, rejected);
  const result = p.hook();
  assert.equal(result.status, 0, result.output);
  assert.equal(p.git('ls-files', '--', file), '');
  assert.equal(p.read(file), rejected);
});

test('a rename followed by another edit cannot pass on the new disk contents', (t) => {
  const p = example(t);
  p.git('mv', file, 'new.mjs');
  p.write('new.mjs', rejected);
  p.git('add', '--', 'new.mjs');
  p.write('new.mjs', fixed);
  const result = p.hook();
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /staged-marker/);
});

test('an unstaged settings edit cannot turn off the commit check', (t) => {
  const p = example(t);
  p.write(file, rejected);
  p.git('add', '--', file);
  p.write(settings, choice([]));
  const result = p.hook();
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /staged-marker/);
});

test('the hook compares the alternate index supplied by Git', (t) => {
  const p = example(t);
  const env = { GIT_INDEX_FILE: join(p.folder, '.git', 'another-index') };
  p.gitWith(env, 'read-tree', 'HEAD');
  p.write(file, rejected);
  p.gitWith(env, 'add', '--', file);
  p.write(file, original);
  assert.equal(p.hook(env).status, 1);
  assert.equal(p.hook().status, 0);
});

test('unrelated work stays out of the commit and is not changed', (t) => {
  const p = example(t);
  p.write(file, fixed);
  p.git('add', '--', file);
  p.write('other.mjs', fixed);
  const result = p.hook();
  assert.equal(result.status, 0, result.output);
  assert.equal(p.git('show', ':other.mjs'), original.trim());
  assert.equal(p.read('other.mjs'), fixed);
});

test('a file hidden by assume-unchanged cannot conceal a stale staged version', (t) => {
  const p = example(t);
  p.write(file, rejected);
  p.git('add', '--', file);
  p.git('update-index', '--assume-unchanged', '--', file);
  p.write(file, fixed);
  const result = p.hook();
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /staged-marker/);
});

test('opting out of commit checks keeps partial commits available', (t) => {
  const p = example(t);
  p.write(settings, choice(['protect-main']));
  p.git('add', '--', settings);
  p.write(file, rejected);
  p.git('add', '--', file);
  p.write(file, fixed);
  const result = p.hook();
  assert.equal(result.status, 0, result.output);
});

test('the final comparison rejects a different staged blob with the same path and status', {
  skip: ONLY_POSIX,
}, (t) => {
  const p = example(t);
  p.write(file, fixed);
  p.git('add', '--', file);
  p.write('.git/later.mjs', rejected);
  const result = p.hook(duringSecretSearch(t, p, `cp .git/later.mjs '${file}' && git add -- '${file}'`));
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /changed/i);
});

test('changing index visibility during validation cannot hide an edit', (t) => {
  const p = example(t);
  p.write(file, rejected);
  p.git('add', '--', file);
  p.git('update-index', '--skip-worktree', '--', file);
  p.write(file, fixed);
  const result = p.hook();
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /staged-marker/);
});

test('an alternate index still scans new files that the default index ignores', (t) => {
  const p = example(t);
  p.write('.gitignore', 'private.mjs\n');
  p.commit('Ignore private files');
  const env = { GIT_INDEX_FILE: join(p.folder, '.git', 'another-index') };
  p.gitWith(env, 'read-tree', 'HEAD');
  p.write('private.mjs', rejected);
  p.gitWith(env, 'add', '--force', '--', 'private.mjs');
  const result = p.hook(env);
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /staged-marker/);
});

test('protecting main alone ignores hidden tool configuration but still protects hook settings', (t) => {
  const p = example(t);
  p.write(settings, choice(['protect-main']));
  p.write('tsconfig.json', '{}');
  p.commit('Protect main only');
  p.git('update-index', '--skip-worktree', 'tsconfig.json');
  p.write(file, fixed);
  p.git('add', '--', file);
  const allowed = p.hook();
  assert.equal(allowed.status, 0, allowed.output);
  p.git('branch', '--force', 'main', 'topic');
  p.git('switch', 'main');
  p.git('update-index', '--skip-worktree', settings);
  p.write(settings, choice([]));
  const blocked = p.hook();
  assert.equal(blocked.status, 1, blocked.output);
  assert.match(blocked.output, /blocked/);
});
