import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import test from 'node:test';
import { CHEAT, GOOD, sceneWithSettings, settingsWith } from './gatekeeper-checks-scene.mjs';
import { assertRefused, BRANCH, lockedScene, NO_SANDBOX, Scene, TASK } from './gatekeeper-scene.mjs';

const lockOf = (scene, task = TASK) => JSON.parse(readFileSync(scene.memory('locks', `${task}.json`), 'utf8'));

function sceneOnDevelop(t) {
  const scene = new Scene(t);
  const settings = { base: 'origin/develop', sandbox: undefined };
  scene.commit('origin', { 'checks/settings.json': settingsWith(settings) });
  scene.git('origin', ['checkout', '--quiet', '-b', 'develop']);
  const onDevelop = { ...settings, gatekeeper: { attempts: 1 } };
  scene.commit('origin', { 'checks/settings.json': settingsWith(onDevelop), 'tests/deep/conftest.py': 'develop\n' });
  scene.git('project', ['pull', '--quiet']);
  scene.git('sandbox', ['fetch', '--quiet']);
  return scene;
}

function buildOn(scene, base, files) {
  scene.build();
  scene.git('sandbox', ['reset', '--quiet', '--hard', base]);
  return scene.commit('sandbox', {
    'tests/locked.test.mjs': 'locked\n',
    'tests/deep/helper.mjs': 'helper\n',
    ...files,
  });
}

test('compares with the base branch in the settings on main, and follows the settings there', (t) => {
  const scene = sceneOnDevelop(t);
  buildOn(scene, 'origin/develop', {});
  const locked = scene.lock();
  assert.equal(locked.status, 0, locked.output);
  buildOn(scene, 'origin/develop', GOOD);
  const run = scene.judge();
  assert.equal(run.status, 2, run.output);
  assert.match(run.output, NO_SANDBOX);
  buildOn(scene, 'origin/main', GOOD);
  assertRefused(scene.judge(), /exactly one commit/);
  assert.match(scene.judge().output, /attempt[\s\S]*\buser\b/i);
});

test('refuses a sandbox without a git remote, also when a folder has its name', (t) => {
  const scene = lockedScene(t);
  scene.build(GOOD);
  scene.git('.', ['clone', '--quiet', '--branch', BRANCH, 'sandbox', 'project/sandbox-ghost']);
  assertRefused(
    scene.lock({ task: 'fix-2', from: `ghost/${BRANCH}` }),
    /remote[\s\S]*sandbox-ghost|sandbox-ghost[\s\S]*remote/,
    2,
  );
  assert.equal(existsSync(scene.memory('locks', 'fix-2.json')), false);
  scene.write(
    `project/.git/noslop/gatekeeper/locks/${TASK}.json`,
    JSON.stringify({ ...lockOf(scene), sandbox: 'ghost' }),
  );
  assertRefused(scene.judge(), /remote[\s\S]*sandbox-ghost|sandbox-ghost[\s\S]*remote/, 2);
});

const GUARDED =
  `requirements/dev.txt requirements/dev.in requirements.in dev.in constraints.txt sitecustomize.py a.vbs a.msi
  a.psm1 karma.conf.js GEMINI.md`.split(/\s+/);

test('asks for a person for more files that install or judge', (t) => {
  const scene = lockedScene(t);
  for (const path of GUARDED.flatMap((name) => [name, `deep/${name}`.toUpperCase()])) {
    scene.build({ ...GOOD, [path]: 'changed\n' });
    const run = scene.judge();
    assertRefused(run, /person/);
    assert.ok(run.output.includes(path), `${path}: ${run.output}`);
  }
});

test('understands the ways to write a path', (t) => {
  const scene = lockedScene(t);
  const same = [
    ['./tests/locked.test.mjs', '.\\tests\\deep\\'],
    ['tests\\locked.test.mjs', './tests/deep'],
    ['./tests'],
  ];
  const filesOf = (task) => lockOf(scene, task).tests.flatMap(({ files }) => files);
  const byPath = (one, other) => one.path.localeCompare(other.path);
  for (const [index, tests] of same.entries()) {
    const task = `path-${index}`;
    const { status, output } = scene.lock({ task, tests });
    assert.equal(status, 0, output);
    assert.deepEqual(filesOf(task).sort(byPath), filesOf(TASK).sort(byPath));
  }
  scene.build({ 'tests/deep/new.mjs': '1\n' });
  for (const index of same.keys()) assertRefused(scene.start('judge.mjs', [`path-${index}`]), /tests\/deep\/new\.mjs/);
});

test('refuses task names that Windows reserves', (t) => {
  const scene = new Scene(t);
  for (const task of ['nul', 'con', 'prn', 'aux', 'com1', 'lpt9']) {
    for (const run of [scene.lock({ task }), scene.start('judge.mjs', [task])]) assertRefused(run, /Windows/, 2);
    assert.equal(existsSync(scene.memory('locks', `${task}.json`)), false, task);
  }
  assert.equal(scene.lock({ task: 'console' }).status, 0);
});

test('gives git an empty folder of its own instead of hooks', (t) => {
  const scene = sceneWithSettings(t);
  scene.build(CHEAT);
  const trace = scene.at('trace.jsonl');
  assertRefused(scene.judge({ env: { GIT_TRACE2_EVENT: trace } }), /locked tests/);
  const started = readFileSync(trace, 'utf8').split('\n').filter(Boolean);
  const words = started.map((line) => JSON.parse(line)).flatMap(({ event, argv }) => (event === 'start' ? argv : []));
  const folders = words.flatMap((word) => /^core\.hooksPath=(.*)$/i.exec(word)?.slice(1) ?? []);
  assert.ok(folders.length > 0);
  for (const folder of new Set(folders)) {
    assert.ok(isAbsolute(folder) && folder !== '/dev/null', folder);
    assert.deepEqual(existsSync(folder) ? readdirSync(folder) : [], []);
  }
});
