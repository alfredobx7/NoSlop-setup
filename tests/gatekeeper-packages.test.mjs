import assert from 'node:assert/strict';
import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { BROKEN, GOOD, GREEN, readLog, sceneWithChecks, settingsWith } from './gatekeeper-checks-scene.mjs';
import { assertRefused } from './gatekeeper-scene.mjs';

const PACKAGE_FILES = {
  'package.json': '{"name":"project"}\n',
  'package-lock.json': '{"lockfileVersion":3}\n',
  'packages/app/package.json': '{"name":"app"}\n',
  'uv.lock': 'version = 1\n',
};
const INSTALLED_FOLDERS = ['node_modules', 'packages/app/node_modules', '.venv'];
const PLACES_TO_WRITE = ['node_modules/needed', 'packages/app/node_modules/deep', '.venv'];
const CHECK_THAT_WRITES = `import { appendFileSync, rmSync, writeFileSync } from 'node:fs';
for (const folder of ${JSON.stringify(PLACES_TO_WRITE)}) {
  appendFileSync(folder + '/changed.txt', 'written by a check');
  writeFileSync(folder + '/new.txt', 'written by a check');
  rmSync(folder + '/removed.txt');
}
await import('./real-check.mjs');
`;
const TOOL_THAT_NEEDS_PACKAGES = `const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { join } = require('node:path');
const packageFor = (folder, name) => createRequire(join(process.cwd(), folder, 'package.json'))(name);
packageFor('.', 'needed');
packageFor('packages/app', 'deep');
readFileSync('.venv/changed.txt');
`;

function moveMain(scene, files) {
  scene.commit('origin', files);
  scene.git('sandbox', ['fetch', '--quiet']);
}

const updateProject = (scene) => scene.git('project', ['pull', '--quiet', '--ff-only', 'origin', 'main']);

function install(scene) {
  const packages = {
    'node_modules/typescript/package.json': '{"name":"typescript","version":"1.0.0"}',
    'node_modules/typescript/bin/tsc': TOOL_THAT_NEEDS_PACKAGES,
    'node_modules/needed/index.js': 'module.exports = 1;',
    'packages/app/node_modules/deep/index.js': 'module.exports = 1;',
  };
  for (const [path, content] of Object.entries(packages)) scene.write(join('project', path), content);
  for (const folder of PLACES_TO_WRITE) {
    for (const name of ['changed.txt', 'removed.txt']) scene.write(join('project', folder, name), 'installed\n');
  }
}

function sceneWithPackages(t, more) {
  const scene = sceneWithChecks(t);
  moveMain(scene, {
    ...PACKAGE_FILES,
    '.gitignore': 'ignored/\nnode_modules\n.venv\n',
    'checks/check.mjs': CHECK_THAT_WRITES,
    'checks/settings.json': settingsWith({ tools: ['typescript'], ...more }),
  });
  updateProject(scene);
  install(scene);
  return scene;
}

function linkInstalledFolders(scene) {
  for (const [index, folder] of INSTALLED_FOLDERS.entries()) {
    const target = scene.at('shared', String(index), 'node_modules');
    mkdirSync(scene.at('shared', String(index)), { recursive: true });
    renameSync(scene.at('project', folder), target);
    symlinkSync(target, scene.at('project', folder), 'junction');
  }
}

function filesIn(folder) {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map(({ parentPath, name }) => join(parentPath, name))
    .sort()
    .map((path) => [path, readFileSync(path, 'utf8')]);
}

const installedNow = (scene) =>
  INSTALLED_FOLDERS.map((folder) => scene.at('project', folder)).map((folder) => ({
    isLink: lstatSync(folder).isSymbolicLink(),
    files: filesIn(folder),
  }));

for (const { name, prepare } of [{ name: 'folders' }, { name: 'links', prepare: linkInstalledFolders }]) {
  test(`gives the checks their own copy of the installed packages: ${name}`, (t) => {
    const scene = sceneWithPackages(t);
    prepare?.(scene);
    scene.build(GOOD);
    const installed = installedNow(scene);
    const worktrees = scene.whatPeopleSee().at(-1);
    assertRefused(scene.judge(), GREEN, 2);
    assert.deepEqual(installedNow(scene), installed);
    assert.equal(scene.whatPeopleSee().at(-1), worktrees);
    assert.deepEqual(readdirSync(scene.at('temporary files')), []);
  });
}

test('judges nothing while the installed packages can be the wrong ones, and gives the attempt back', (t) => {
  const scene = sceneWithPackages(t, { gatekeeper: { attempts: 1 } });
  const assertNotJudged = () => {
    const run = scene.judge();
    assertRefused(run, /newest[\s\S]*\binstall\b/i, 2);
    assert.match(run.output, /origin\/main/);
    assert.equal(readLog(scene).at(-1).result, 'not judged');
  };
  moveMain(scene, { 'package-lock.json': '{"lockfileVersion":4}\n' });
  scene.build(BROKEN);
  assertNotJudged();
  updateProject(scene);
  for (const path of Object.keys(PACKAGE_FILES)) {
    for (const content of ['{"name":"other"}\n', null]) {
      scene.write(join('project', path), content);
      assertNotJudged();
    }
    scene.git('project', ['checkout', '--quiet', '--', path]);
  }
  assertRefused(scene.judge(), /the test broke/);
});

test('does not stop a project without packages when its package files are old', (t) => {
  const scene = sceneWithChecks(t);
  moveMain(scene, PACKAGE_FILES);
  scene.build(GOOD);
  assertRefused(scene.judge(), GREEN, 2);
});
