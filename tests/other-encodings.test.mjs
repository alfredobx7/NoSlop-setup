import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { addChecks, createAgreedProject, flow } from './walk-the-flow.mjs';

const OPTIONS = ['--for', 'web', '--tools', 'gitleaks', '--tests', 'node --test', '--test-file', 'node --test'];
const LATIN_1 = Buffer.from('# Råd för oss\n', 'latin1');
const UTF_16 = Buffer.from('\ufeff# Råd för oss\n', 'utf16le');
const bytesOf = (project, file) => readFileSync(join(project.folder, file));

function assertRefuses(project, bytes, { status, output }) {
  assert.equal(status, 1);
  assert.match(output, /AGENTS\.md[\s\S]*UTF-8/);
  assert.deepEqual(bytesOf(project, 'AGENTS.md'), bytes);
}

test('an update changes nothing when it cannot read a file that it adds lines to', (t) => {
  const project = createAgreedProject(t);
  addChecks(project);
  const ours = Buffer.from(project.read('AGENTS.md').replace('Work on a branch', 'Work on any branch'));
  project.write('checks/results.mjs', 'export const mine = true;\n');
  for (const bytes of [Buffer.concat([LATIN_1, ours]), UTF_16]) {
    project.write('AGENTS.md', bytes);
    assertRefuses(project, bytes, project.runScript('update-checks.mjs', '--replace'));
    assertRefuses(project, bytes, flow(project, 'hooks', '--off', 'dashboard', '--answer', 'Not that one'));
  }
  assert.equal(project.read('checks/results.mjs'), 'export const mine = true;\n');
});

test('adding the checks changes nothing when it cannot read a file that it adds lines to', (t) => {
  for (const bytes of [LATIN_1, UTF_16]) {
    const project = createAgreedProject(t, { 'AGENTS.md': bytes });
    assertRefuses(project, bytes, project.runScript('add-checks.mjs', ...OPTIONS));
    assert.equal(project.git('status', '--porcelain'), '');
  }
});
