import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import test from 'node:test';
import { putProgram, RUFF_IN_TOOLS, RUFF_IN_VENV, sceneFor } from './lint-in-sandbox-scene.mjs';

const MODES = ['commit', 'fast', 'push'];
const SUFFIX = process.platform === 'win32' ? '.exe' : '';

function assertNothingRanOnTheComputer(project, output) {
  assert.deepEqual(project.noted('computer.jsonl'), [], output);
  assert.deepEqual(project.noted('from-the-code.jsonl'), [], output);
}

for (const mode of MODES) {
  test(`when Docker is off, the check stops and nothing runs on the computer: ${mode}`, (t) => {
    const project = sceneFor(t);
    putProgram(project.scene, join(project.folder, RUFF_IN_VENV));
    writeFileSync(project.at('docker-is-off'), '');
    project.write('one.py', 'one = 1\n');
    const { status, output } = project.check(mode);
    assert.notEqual(status, 0, output);
    assert.match(output, /docker is not running/i);
    assertNothingRanOnTheComputer(project, output);
  });

  test(`when the image lacks a tool, the check stops and says what to do: ${mode}`, (t) => {
    const project = sceneFor(t);
    putProgram(project.scene, join(project.folder, RUFF_IN_VENV));
    putProgram(project.scene, join(project.folder, RUFF_IN_TOOLS));
    project.git('add', '--force', RUFF_IN_TOOLS);
    project.git('commit', '--quiet', '--message', 'Add a program');
    rmSync(project.at('image', 'ruff'));
    project.write('one.py', 'one = 1\n');
    const { status, output } = project.check(mode);
    assert.notEqual(status, 0, output);
    assert.match(output, /Ruff/);
    assert.match(output, /checks\/tools\.json|"install"|"setup"/);
    assertNothingRanOnTheComputer(project, output);
  });

  test(`old findings are not new, with one container for the code and one for the old code: ${mode}`, (t) => {
    const project = sceneFor(t, { files: { 'old.py': 'BAD = 1\n' } });
    putProgram(project.scene, join(project.folder, RUFF_IN_VENV));
    project.write('new.py', 'new = 1\n');
    const first = project.check(mode);
    assert.equal(first.status, 0, first.output);
    assert.match(first.output, /0 new errors, 0 new warnings, 1 old/);
    assert.ok(project.noted('containers.jsonl').length <= 2, first.output);
    assertNothingRanOnTheComputer(project, first.output);
  });
}

test('the old findings stay cached, and a new finding starts no more containers than needed', (t) => {
  const project = sceneFor(t, { files: { 'old.py': 'BAD = 1\n' } });
  project.write('new.py', 'new = 1\n');
  project.check();
  const before = project.noted('containers.jsonl').length;
  project.write('new.py', 'BAD = 2\n');
  const { status, output } = project.check();
  assert.notEqual(status, 0, output);
  assert.match(output, /1 new error, 0 new warnings, 1 old/);
  assert.match(output, /new\.py/);
  assert.equal(project.noted('containers.jsonl').length - before, 1, output);
});

test('a check without findings starts one container', (t) => {
  const project = sceneFor(t, { tools: ['ruff', 'biome'] });
  project.write('one.py', 'one = 1\n');
  const { status, output } = project.check();
  assert.equal(status, 0, output);
  assert.equal(project.noted('containers.jsonl').length, 1, output);
  assert.deepEqual([...new Set(project.noted('image-runs.jsonl'))].sort(), ['biome', 'ruff'], output);
});

test('gitleaks stays on the computer, and one inside the project is never found', (t) => {
  const project = sceneFor(t, { tools: ['gitleaks'], files: { 'gitleaks.toml': '' } });
  const outside = project.at('programs', `gitleaks${SUFFIX}`);
  const inside = join(project.folder, dirname(RUFF_IN_VENV), `gitleaks${SUFFIX}`);
  putProgram(project.scene, outside);
  putProgram(project.scene, inside);
  project.write('one.txt', 'one\n');
  const path = [dirname(inside), project.env[project.pathName]].join(delimiter);
  const { output } = project.check('fast', { [project.pathName]: path });
  const started = project.noted('computer.jsonl');
  assert.ok(started.length > 0, output);
  assert.deepEqual(
    started.filter((program) => program !== outside),
    [],
    output,
  );
});

test('the guide no longer says that lint and types run on the computer', () => {
  const guide = readFileSync(new URL('../skills/noslop-setup/references/choices.md', import.meta.url), 'utf8');
  assert.doesNotMatch(guide, /still run on the computer, because they only read/);
});
