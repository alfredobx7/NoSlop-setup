import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { createProject } from './temporary-project.mjs';

const OPTIONS = ['--for', 'web', '--tools', 'ast-grep', '--tests', 'node --test', '--test-file', 'node --test'];

test('adds only the tools that the user chose', (t) => {
  const project = createProject(t, { 'package.json': '{}\n' });
  const { status, output } = project.runScript('add-checks.mjs', ...OPTIONS);
  assert.equal(status, 0, output);
  const settings = JSON.parse(readFileSync(join(project.folder, 'checks/settings.json'), 'utf8'));
  assert.deepEqual(settings.tools, ['ast-grep']);
  assert.equal(existsSync(join(project.folder, 'biome.json')), false);
});

test('writes nothing when it only lists', (t) => {
  const project = createProject(t, { 'package.json': '{}\n' });
  project.commit('Start');
  const { status, output } = project.runScript('add-checks.mjs', ...OPTIONS, '--list');
  assert.equal(status, 0, output);
  assert.match(output, /Would add \d+ files/);
  assert.equal(project.git('status', '--porcelain'), '');
});

test('keeps a settings file that the project already has', (t) => {
  const own = 'ruleDirs:\n  - my-rules\n';
  const project = createProject(t, { 'package.json': '{}\n', 'sgconfig.yml': own });
  const { output } = project.runScript('add-checks.mjs', ...OPTIONS);
  assert.match(output, /were not changed/);
  assert.equal(readFileSync(join(project.folder, 'sgconfig.yml'), 'utf8'), own);
});
