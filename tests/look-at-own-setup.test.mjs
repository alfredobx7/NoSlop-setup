import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { createProject } from './temporary-project.mjs';

const CODE = {
  'package.json': '{}\n',
  'biome.json': '{ "formatter": { "enabled": true } }\n',
  'src/start.js': 'export const start = 1;\n',
};
const SETTINGS = 'checks/settings.json';
const settings = JSON.stringify({
  tools: ['biome', 'biome-format', 'gitleaks'],
  hooks: ['protect-main', 'check-push'],
  tests: { all: 'node --test', file: ['node', '--test'] },
});

const OWN_HOOK = '#!/bin/sh\nexit 0\n';

function look(t, files, hooks = {}, { hooksPath = '.git/hooks', folder = 'src' } = {}) {
  const project = createProject(t, { ...CODE, ...files });
  project.commit('Start');
  for (const [name, text] of Object.entries(hooks)) {
    project.write(`.git/hooks/${name}`, text);
  }
  project.git('config', 'core.hooksPath', hooksPath);
  mkdirSync(join(project.folder, folder), { recursive: true });
  const { status, output } = project.runScript('look-at-project.mjs');
  assert.equal(status, 0, output);
  const [found, missing] = output.split('Details:')[0].split('Not found.');
  return { found, missing };
}

test('what the user chose for the checks is never called missing', (t) => {
  const { found, missing } = look(t, { [SETTINGS]: settings }, { 'pre-push': '#!/bin/sh\n: NoSlop\n' });
  assert.match(found, /Formatting, JavaScript, TypeScript and CSS: Biome \(checks\/settings\.json/);
  assert.match(found, /Tests, JavaScript and TypeScript: Node's test runner \(checks\/settings\.json\)/);
  assert.match(found, /Git hooks: NoSlop \(pre-push\)/);
  assert.doesNotMatch(missing, /Formatting|Tests|Git hooks|secrets/);
});

test('without the checks, the same areas are still missing', (t) => {
  const { missing } = look(t, {});
  assert.match(missing, /Formatting, JavaScript, TypeScript and CSS/);
  assert.match(missing, /Tests, JavaScript and TypeScript/);
  assert.match(missing, /Git hooks/);
});

test('chosen hooks that are off on this computer are shown as off', (t) => {
  const { found, missing } = look(t, { [SETTINGS]: settings });
  assert.match(found, /Git hooks: NoSlop, but NOT turned on \(checks\/settings\.json\)/);
  assert.doesNotMatch(missing, /Git hooks/);
});

test('hooks of the user in the folder of git are found', (t) => {
  const { found, missing } = look(t, {}, { 'pre-commit': '#!/bin/sh\nexit 0\n' });
  assert.match(found, /Git hooks: Hooks in \.git\/hooks \(pre-commit\)/);
  assert.doesNotMatch(missing, /Git hooks/);
});

const UNREADABLE = [
  { name: 'are broken', text: '{ broken', problem: /checks\/settings\.json could not be read/ },
  {
    name: 'have one tool instead of a list',
    text: '{ "tools": "biome" }',
    problem: /checks\/settings\.json needs "tools", a list/,
  },
];

for (const { name, text, problem } of UNREADABLE) {
  test(`settings that ${name} are named, and the rest is still shown`, (t) => {
    const { found } = look(t, { [SETTINGS]: text });
    assert.match(found, problem);
    assert.match(found, /Lint, JavaScript and TypeScript: Biome/);
  });
}

test('a hook of the user is shown next to ours, also when ours are off', (t) => {
  const own = { 'pre-commit': '#!/bin/sh\nexit 0\n' };
  const off = look(t, { [SETTINGS]: settings }, own);
  assert.match(off.found, /Git hooks: NoSlop, but NOT turned on \(.*\), Hooks in \.git\/hooks \(pre-commit\)/);
  const on = look(t, { [SETTINGS]: settings }, { ...own, 'pre-push': '#!/bin/sh\n: NoSlop\n' });
  assert.match(on.found, /Git hooks: NoSlop \(pre-push\), Hooks in \.git\/hooks \(pre-commit\)/);
});

test('a folder with the name of a hook is not a hook, and stops nothing', (t) => {
  const { found } = look(t, {}, { 'pre-commit': OWN_HOOK }, { folder: '.git/hooks/pre-push.d' });
  assert.match(found, /Git hooks: Hooks in \.git\/hooks \(pre-commit\)/);
});

test('hooks that are turned off with a path that is no folder stop nothing', (t) => {
  const { missing } = look(t, {}, { 'pre-commit': OWN_HOOK }, { hooksPath: 'package.json' });
  assert.match(missing, /Git hooks/);
});

test('active hooks are found next to hook files that git does not use', (t) => {
  const { found } = look(t, { 'hooks/pre-push': OWN_HOOK }, { 'pre-commit': OWN_HOOK });
  assert.match(found, /Git hooks: Hooks in \.git\/hooks \(pre-commit\), Hooks of its own \(hooks\/pre-push\)/);
});

test('active hooks in a folder of the project are named once', (t) => {
  const { found } = look(t, { '.githooks/pre-commit': OWN_HOOK }, {}, { hooksPath: '.githooks' });
  assert.match(found, /Git hooks: Hooks of its own \(\.githooks\/pre-commit\)\n/);
});
