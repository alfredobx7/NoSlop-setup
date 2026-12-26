import assert from 'node:assert/strict';
import { chmodSync, existsSync, rmSync } from 'node:fs';
import test from 'node:test';
import { assertRefused, BRANCH, lockedScene, NOT_RUN_YET, nodeProgram, TASK } from './gatekeeper-scene.mjs';

const GOOD = { 'code.mjs': 'export const answer = 2;\n' };
const ORDINARY = [
  'å/ä ö.md',
  'console.mjs',
  'com10',
  'a..b',
  'a~b',
  '[id].tsx',
  'tests/other.mjs',
  'tests/deep-2/a.mjs',
];
const NEAR_GUARDED = [
  'docs/package.md',
  'src/checks-of-mine.mjs',
  'src/agents.mjs',
  'src/exe.mjs',
  'src/github/a.mjs',
  'src/config.mjs',
  'src/configuration/a.mjs',
  'src/workspace.ts',
  'docs/a.b.md',
  'locales/en.json',
  'src/ini.mjs',
];

const assertNotRunYet = ({ status, output }) => {
  assert.match(output, NOT_RUN_YET);
  assert.equal(status, 2, output);
};

test('says that the checks have not run yet for a good commit, and never exits with 0', (t) => {
  const scene = lockedScene(t);
  const files = Object.fromEntries([...ORDINARY, ...NEAR_GUARDED].map((path) => [path, '1\n']));
  const commit = scene.build({ ...GOOD, ...files });
  assertNotRunYet(scene.judge());
  assertRefused(scene.judge({}, '--publish'), /cannot publish yet/, 2);
  assertNotRunYet(scene.judge({ env: { GIT_DIR: scene.at('planted'), GIT_INDEX_FILE: scene.at('planted') } }));
  const refs = scene.git('project', ['for-each-ref', '--format=%(objectname)', `refs/noslop/gatekeeper/${TASK}/`]);
  for (const id of [commit, scene.git('origin', ['rev-parse', 'main'])]) assert.ok(refs.includes(id), refs);
});

test('wakes the sandbox before the fetch', (t) => {
  const scene = lockedScene(t);
  scene.build(GOOD);
  scene.fallAsleep();
  assertNotRunYet(scene.judge());
  assert.equal(scene.sbxCalls(), '["exec","box","true"]\n');
});

test('leaves nothing in the project and runs none of its hooks', (t) => {
  const scene = lockedScene(t);
  scene.build(GOOD);
  scene.git('sandbox', ['tag', 'planted']);
  scene.git('project', ['config', 'remote.sandbox-box.tagOpt', '--tags']);
  const marker = scene.at('hook-ran');
  for (const hook of ['post-checkout', 'reference-transaction', 'post-index-change']) {
    scene.write(`project/.git/hooks/${hook}`, `#!/bin/sh\necho ran >> '${marker.replaceAll('\\', '/')}'\n`);
    chmodSync(scene.at('project', '.git', 'hooks', hook), 0o755);
  }
  const before = scene.whatPeopleSee();
  rmSync(marker, { force: true });
  assertNotRunYet(scene.judge());
  assert.equal(existsSync(marker), false);
  assert.deepEqual(scene.whatPeopleSee(), before);
  scene.git('project', ['update-ref', 'refs/heads/proof', 'HEAD']);
  assert.equal(existsSync(marker), true);
});

const mergeTwoParents = (scene) => {
  const second = scene.build(GOOD);
  const parents = ['-p', 'origin/main', '-p', second];
  scene.moveBranch(scene.git('sandbox', ['commit-tree', `${second}^{tree}`, ...parents, '-m', 'Merge']));
};

test('stops a commit with the wrong shape', (t) => {
  const scene = lockedScene(t);
  const shapes = [
    { prepare: () => scene.moveBranch('origin/main'), words: /exactly one commit/ },
    { prepare: () => scene.build(GOOD) && scene.commit('sandbox', { 'code.mjs': '3\n' }), words: /exactly one commit/ },
    { prepare: () => mergeTwoParents(scene), words: /exactly one commit/ },
    { prepare: () => scene.buildRawEntry('link', '120000'), words: /symbolic link/ },
    { prepare: () => scene.buildRawEntry('module', '160000', 'commit'), words: /submodule/ },
    { prepare: () => scene.build({ '.gitattributes': '* -text\n' }), words: /\.gitattributes/ },
    { prepare: () => scene.build({ 'deep/.GitAttributes': '* -text\n' }), words: /\.GitAttributes/ },
    { prepare: () => scene.build({ '.gitmodules': '[submodule "a"]\n' }), words: /\.gitmodules/ },
    { prepare: () => scene.buildRawEntry('TESTS'), words: /Windows/ },
    { prepare: () => scene.build(GOOD) && scene.commit('origin', { 'other.mjs': '1\n' }), words: /exactly one commit/ },
  ];
  for (const { prepare, words } of shapes) {
    prepare();
    assertRefused(scene.judge(), words);
  }
});

test('stops a dangerous path and never prints control characters', (t) => {
  const scene = lockedScene(t);
  const hidden = ['a\u001b[2Jb', 'a\nb', 'a\u007fb', 'a\u202eb', 'a\u200bb'];
  const windows = ['nul.txt', 'AUX', 'LPT¹.txt', 'a\\b', 'C:a', 'a?', 'a.', 'a ', 'PACKAG~1.JSO', '--config=evil.mjs'];
  for (const name of [...hidden, ...windows]) {
    scene.buildRawEntry(name);
    const run = scene.judge();
    assertRefused(run, /dangerous path/);
    assert.equal(run.output.includes(name), windows.includes(name), JSON.stringify(name));
  }
});

test('could not judge when the sandbox, the branch or main cannot be read', (t) => {
  const scene = lockedScene(t);
  const damaged = () => {
    const tree = scene.git('sandbox', ['rev-parse', `${scene.build(GOOD)}^{tree}`]);
    const text = `tree ${tree}\nparent ${scene.git('origin', ['rev-parse', 'main'])}\nauthor a\ncommitter a\n\nBroken\n`;
    const arguments_ = ['hash-object', '-t', 'commit', '-w', '--stdin', '--literally'];
    scene.moveBranch(scene.git('sandbox', arguments_, text));
  };
  const good = () => scene.build(GOOD);
  const rename = (from, to) => scene.git('sandbox', ['branch', '--quiet', '--move', from, to]);
  const removeOrigin = () => {
    rename('moved', BRANCH);
    rmSync(scene.at('origin'), { recursive: true });
  };
  const problems = [
    { prepare: damaged, words: /could not/i },
    { prepare: () => scene.buildRawEntry('..'), words: /could not/i },
    { prepare: good, words: /box.*could not/i, env: { NOSLOP_SBX: nodeProgram('process.exit(4)') } },
    { prepare: good, words: /box.*could not/i, env: { NOSLOP_SBX: JSON.stringify([scene.at('absent')]) } },
    { prepare: () => rename(BRANCH, 'moved'), words: /work\/fix/ },
    { prepare: removeOrigin, words: /main/ },
  ];
  for (const { prepare, words, env } of problems) {
    prepare();
    assertRefused(scene.judge({ env }), words, 2);
  }
});
