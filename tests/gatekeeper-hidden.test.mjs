import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { assertRefused, lockedScene, NO_SANDBOX, Scene, TASK } from './gatekeeper-scene.mjs';

const GOOD = { 'code.mjs': 'export const answer = 2;\n' };
const MOST_NAMED_FILES = 10;
const SETTINGS = `.eslintignore .prettierignore .stylelintignore .pnp.cjs .pnp.loader.mjs .unknown-tool-rc
  .unknown-folder/a.mjs .env unknown.config.ts vite.config.unknown.js unknown.workspace.json unknown.toml unknown.ini
  unknown.cfg lefthook-local.yml pylintrc.toml`.split(/\s+/);
const GIT_SETTINGS = ['.gitattributes', '.gitmodules'];
const inTop = (path) => path;
const deeper = (path) => `deep/${path}`;
const inCapitals = (path) => path.toUpperCase();
const PLACES = [inTop, deeper, inCapitals, (path) => inCapitals(deeper(path))];
const PLACES_ON_MAIN = [inTop, deeper, (path) => `other/${inCapitals(path)}`];

const filesWith = (paths, content) => Object.fromEntries(paths.map((path) => [path, content]));

function findUnnamed(scene, paths, content) {
  const unnamed = [];
  for (let start = 0; start < paths.length; start += MOST_NAMED_FILES) {
    const batch = paths.slice(start, start + MOST_NAMED_FILES);
    scene.build({ ...GOOD, ...filesWith(batch, content) });
    const { output } = scene.judge();
    const named = output.split(/[\s(),]+/);
    unnamed.push(...batch.filter((path) => !named.includes(path)));
  }
  return unnamed;
}

function assertPersonAsked(scene, path, content) {
  scene.build({ ...GOOD, [path]: content });
  const run = scene.judge();
  assertRefused(run, /person/);
  assert.ok(run.output.includes(path), `${path}: ${run.output}`);
}

test('asks for a person when a hidden file or a settings file is added', (t) => {
  const scene = lockedScene(t);
  const unguarded = PLACES.flatMap((place) => findUnnamed(scene, SETTINGS.map(place), 'new\n'));
  assert.deepEqual(unguarded, []);
});

test('asks for a person when a hidden file or a settings file is removed', (t) => {
  const scene = lockedScene(t);
  const paths = PLACES_ON_MAIN.flatMap((place) => SETTINGS.map(place));
  scene.commit('origin', filesWith(paths, 'old\n'));
  scene.git('sandbox', ['fetch', '--quiet']);
  assert.deepEqual(findUnnamed(scene, paths, null), []);
});

test('asks for a person when git settings are added or removed', (t) => {
  const scene = lockedScene(t);
  for (const path of PLACES.flatMap((place) => GIT_SETTINGS.map(place))) assertPersonAsked(scene, path, 'new\n');
  assertPersonAsked(scene, '.gitattributes', null);
  scene.commit('origin', { '.gitmodules': 'old\n' });
  scene.git('sandbox', ['fetch', '--quiet']);
  assertPersonAsked(scene, '.gitmodules', null);
});

const assertNoLock = (scene, path) => {
  const run = scene.lock();
  assertRefused(run, /person.*on main first/);
  assert.ok(run.output.includes(path), run.output);
  assert.equal(existsSync(scene.memory('locks', `${TASK}.json`)), false, path);
};

test('makes no lock for tests with new or changed git attributes', (t) => {
  const scene = new Scene(t);
  for (const path of ['tests/deep/.gitattributes', 'tests/deep/.GitAttributes']) {
    scene.build({ [path]: '* -text\n' });
    assertNoLock(scene, path);
  }
  const path = 'tests/deep/.gitattributes';
  scene.commit('origin', { [path]: '* text\n' });
  scene.git('sandbox', ['fetch', '--quiet']);
  scene.build({ [path]: '* -text\n' });
  assertNoLock(scene, path);
});

function commitRaw(scene, repository, base, changes) {
  const kept = scene
    .git(repository, ['ls-tree', '-z', base])
    .split('\0')
    .filter((entry) => entry && !Object.hasOwn(changes, entry.split('\t')[1]));
  const changed = Object.entries(changes)
    .filter(([, content]) => content !== null)
    .map(([name, content]) => {
      const id = scene.git(repository, ['hash-object', '-w', '--stdin'], content);
      return `100644 blob ${id}\t${name}`;
    });
  const entries = [...kept, ...changed].map((entry) => `${entry}\0`).join('');
  const tree = scene.git(repository, ['mktree', '-z'], entries);
  return scene.git(repository, ['commit-tree', tree, '-p', base, '-m', 'Raw commit']);
}

test('stops double names on Windows only when the commit adds or changes one of them', (t) => {
  const scene = lockedScene(t);
  const withTests = scene.build();
  const main = commitRaw(scene, 'origin', 'main', { 'Pair.md': 'first\n', 'pair.md': 'second\n' });
  scene.git('origin', ['update-ref', 'refs/heads/main', main]);
  scene.git('sandbox', ['fetch', '--quiet']);
  const testsFolder = scene.git('sandbox', ['ls-tree', '-z', withTests, 'tests']);
  const tree = scene.git('sandbox', ['mktree', '-z'], `${scene.git('sandbox', ['ls-tree', '-z', main])}${testsFolder}`);
  const base = scene.git('sandbox', ['commit-tree', tree, '-p', main, '-m', 'Tests']);
  const judge = (changes) => {
    scene.build();
    const draft = commitRaw(scene, 'sandbox', base, changes);
    const commit = scene.git('sandbox', ['commit-tree', `${draft}^{tree}`, '-p', main, '-m', 'Task']);
    scene.moveBranch(commit);
    return scene.judge();
  };
  for (const changes of [GOOD, { 'pair.md': null }]) {
    const { status, output } = judge(changes);
    assert.match(output, NO_SANDBOX);
    assert.equal(status, 2, output);
  }
  const doubled = [{ 'Pair.md': 'changed\n' }, { 'pair.md': 'changed\n' }, { 'PAIR.md': 'third\n' }];
  for (const changes of [...doubled, { 'New.md': '1\n', 'new.md': '2\n' }]) assertRefused(judge(changes), /Windows/);
});
