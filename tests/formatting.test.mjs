import assert from 'node:assert/strict';
import { symlinkSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chooseTools, isFileFor, packagesOf } from '../skills/noslop-setup/scripts/chosen-tools.mjs';
import { readRuff } from '../skills/noslop-setup/templates/shared/checks/format-tools.mjs';
import { addChecks, createAgreedProject } from './walk-the-flow.mjs';

const PACKAGES = fileURLToPath(new URL('../node_modules', import.meta.url));

function createFormatted(t, files) {
  const project = createAgreedProject(t, { 'package.json': '{ "private": true }\n', ...files }, { hooks: 'none' });
  symlinkSync(PACKAGES, join(project.folder, 'node_modules'), 'junction');
  project.write('.gitignore', 'node_modules/\n');
  project.commit('Ignore the packages');
  project.git('switch', '--quiet', '--create', 'feature');
  addChecks(project, '--tools', 'biome-format');
  return project;
}

test('formats a new project from the start', (t) => {
  assert.deepEqual(chooseTools(['web', 'python']), [
    'biome',
    'ruff',
    'pyright',
    'ast-grep',
    'biome-format',
    'ruff-format',
    'gitleaks',
  ]);
  assert.equal(isFileFor(['biome-format'], 'checks/biome/no-timers.grit'), true);
  assert.deepEqual(packagesOf(['biome', 'biome-format']), ['@biomejs/biome']);
  assert.equal(isFileFor(['biome-format'], 'biome.json'), true);
  assert.equal(isFileFor(['ruff-format'], 'biome.json'), false);
  const project = createFormatted(t, {});
  project.write('src/new.js', 'export const one  =  1\n');
  const stopped = project.runInProject('checks/check.mjs', '--fast');
  assert.equal(stopped.status, 1, stopped.output);
  assert.match(stopped.output, /src\/new\.js[\s\S]*node checks\/format\.mjs/);
  const formatted = project.runInProject('checks/format.mjs');
  assert.equal(formatted.status, 0, formatted.output);
  assert.equal(project.read('src/new.js'), 'export const one = 1;\n');
  const green = project.runInProject('checks/check.mjs', '--fast');
  assert.equal(green.status, 0, green.output);
});

test('stops only new files when the old code is not formatted', (t) => {
  const project = createFormatted(t, { 'src/old.js': 'export const old  =  1\n' });
  project.runInProject('checks/format.mjs');
  project.write('src/old.js', 'export const old  =  1\n');
  const { status, output } = project.runInProject('checks/check.mjs', '--fast');
  assert.equal(status, 0, output);
  project.write('src/new.js', 'export const one  =  1\n');
  const stopped = project.runInProject('checks/check.mjs', '--fast');
  assert.equal(stopped.status, 1, stopped.output);
});

test('says so when the formatter is turned off', (t) => {
  const project = createFormatted(t, { 'src/start.js': 'export const start = 1;\n' });
  project.write('biome.json', '{ "formatter": { "enabled": false } }\n');
  const { status, output } = project.runInProject('checks/check.mjs', '--fast');
  assert.equal(status, 1, output);
  assert.match(output, /formatter is turned off/);
});

test('reads what Ruff says about Python files', () => {
  const found = [
    { filename: 'new.py', code: null, name: 'unformatted' },
    { filename: 'old.py', code: null, name: 'invalid-syntax' },
  ];
  assert.deepEqual(
    readRuff({ stdout: JSON.stringify(found), stderr: '' }).map(({ file, stops }) => ({ file, stops })),
    [{ file: 'new.py', stops: true }],
  );
  assert.deepEqual(readRuff({ stdout: '[]\n', stderr: '' }), []);
  assert.deepEqual(readRuff({ exitCode: 0, stdout: '', stderr: 'warning: No Python files found' }), []);
  assert.throws(() => readRuff({ exitCode: 2, stdout: '', stderr: 'ruff failed' }), /ruff failed/);
});
