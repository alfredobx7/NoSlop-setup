import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { addChecks, createAgreedProject, flow } from './walk-the-flow.mjs';

const LIST = 'checks/noslop-files.txt';
const FILE = 'checks/results.mjs';
const isThere = (project, file) => existsSync(join(project.folder, file));

function createWithChecks(t) {
  const project = createAgreedProject(t);
  addChecks(project);
  project.commit('Add the checks');
  return project;
}

function pretendOlder(project, file, text) {
  const name = file.slice('checks/'.length);
  const line = new RegExp(`^[0-9a-f]{64}  ${name}$`, 'm');
  project.write(file, text);
  project.write(LIST, project.read(LIST).replace(line, `${project.fingerprintOf(text)}  ${name}`));
}

test('an update shows its list and changes nothing before the user has chosen', (t) => {
  const project = createWithChecks(t);
  pretendOlder(project, FILE, 'export const old = true;\n');
  project.commit('An older version');
  const { status, output } = project.runScript('update-checks.mjs');
  assert.equal(status, 0);
  assert.match(output, /results\.mjs/);
  assert.match(output, /Nothing was changed/);
  assert.equal(project.git('status', '--porcelain'), '');
});

test('an update keeps the checks that the user changed, and the setup accepts it', (t) => {
  const project = createWithChecks(t);
  pretendOlder(project, 'checks/git.mjs', 'export const old = true;\n');
  project.write(FILE, 'export const mine = true;\n');
  assert.match(project.runScript('update-checks.mjs').output, /you changed[\s\S]*results\.mjs/);
  assert.equal(project.runScript('update-checks.mjs', '--keep').status, 0);
  assert.equal(project.read(FILE), 'export const mine = true;\n');
  assert.notEqual(project.read('checks/git.mjs'), 'export const old = true;\n');
  project.git('switch', '--quiet', '--create', 'update');
  flow(project, 'done', 'branch');
  const { status, output } = flow(project, 'done', 'checks');
  assert.equal(status, 0, output);
});

test('the setup does not accept a changed check that the user has not chosen to keep', (t) => {
  const project = createWithChecks(t);
  project.write(FILE, 'export const mine = true;\n');
  project.git('switch', '--quiet', '--create', 'update');
  flow(project, 'done', 'branch');
  assert.match(flow(project, 'done', 'checks').output, /results\.mjs/);
});

test('an update keeps the settings and the files of the project, also when it replaces everything', (t) => {
  const project = createWithChecks(t);
  const settings = project.read('checks/settings.json');
  project.write('checks/rules/own.yml', 'id: own\n');
  project.write(FILE, 'export const mine = true;\n');
  assert.equal(project.runScript('update-checks.mjs', '--replace').status, 0);
  assert.equal(project.read('checks/settings.json'), settings);
  assert.equal(project.read('checks/rules/own.yml'), 'id: own\n');
  assert.notEqual(project.read(FILE), 'export const mine = true;\n');
  assert.ok(isThere(project, '.checks/updates'));
});

test('adding the checks again does not forget what the user chose to keep', (t) => {
  const project = createWithChecks(t);
  project.write(FILE, 'export const mine = true;\n');
  project.runScript('update-checks.mjs', '--keep');
  const list = project.read(LIST);
  assert.match(list, /^kept {2}results\.mjs$/m);
  addChecks(project);
  assert.equal(project.read(LIST), list);
  assert.equal(project.read(FILE), 'export const mine = true;\n');
});

test('saves only the list when that is all that is missing', (t) => {
  const project = createWithChecks(t);
  const list = project.read(LIST);
  rmSync(join(project.folder, LIST));
  assert.match(project.runScript('update-checks.mjs').output, /up to date/);
  assert.equal(project.read(LIST), list);
});

test('the setup names the files that the user keeps', (t) => {
  const project = createWithChecks(t);
  project.write(FILE, 'export const mine = true;\n');
  project.runScript('update-checks.mjs', '--keep');
  project.git('switch', '--quiet', '--create', 'update');
  flow(project, 'done', 'branch');
  assert.match(flow(project, 'done', 'checks').output, /keeps? .*checks\/results\.mjs/);
});

test('takes only one choice', (t) => {
  const project = createWithChecks(t);
  const { status, output } = project.runScript('update-checks.mjs', '--keep', '--replace');
  assert.equal(status, 1);
  assert.match(output, /one of/);
});
