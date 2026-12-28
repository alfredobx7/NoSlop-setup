import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { putProgram, RUFF_IN_TOOLS, RUFF_IN_VENV, sceneFor } from './lint-in-sandbox-scene.mjs';

const MODES = ['commit', 'fast', 'push'];
const IN_CONTAINER = { program: 'docker', image: 'node:22-slim' };
const ON_COMPUTER = { ...IN_CONTAINER, toolsOnComputer: true };
function sceneWith(t, sandbox) {
  const project = sceneFor(t, { sandbox, files: { 'installed.py': 'one = 1\n' } });
  putProgram(project.scene, join(project.folder, RUFF_IN_VENV));
  project.write('one.py', 'one = 1\n');
  return project;
}

function choose(project, sandbox) {
  const settings = JSON.parse(project.read('checks/settings.json'));
  project.write('checks/settings.json', JSON.stringify({ ...settings, sandbox }));
}

for (const mode of MODES) {
  test(`with the tools chosen for the computer, the build and the tests stay in the container: ${mode}`, (t) => {
    const project = sceneWith(t, ON_COMPUTER);
    const { status, output } = project.check(mode);
    assert.equal(status, 0, output);
    assert.ok(project.noted('computer.jsonl').length > 0, output);
    assert.deepEqual(project.noted('image-runs.jsonl'), [], output);
    assert.equal(project.noted('containers.jsonl').length > 0, mode === 'push', output);
  });

  test(`with the tools on the computer, a program in the commit is refused by name: ${mode}`, (t) => {
    const project = sceneWith(t, ON_COMPUTER);
    putProgram(project.scene, join(project.folder, RUFF_IN_TOOLS));
    project.git('add', '--force', RUFF_IN_TOOLS);
    project.git('commit', '--quiet', '--message', 'Add a program');
    const { status, output } = project.check(mode);
    assert.notEqual(status, 0, output);
    assert.match(output.replaceAll('\\', '/'), /\.tools\/ruff\/bin\/ruff/);
    assert.deepEqual(project.noted('computer.jsonl'), [], output);
  });
}

for (const [name, base] of [
  ['the tools move into the container', ON_COMPUTER],
  ['a sandbox is added', null],
]) {
  test(`a stricter choice needs no record: ${name}`, (t) => {
    const project = sceneWith(t, base);
    choose(project, IN_CONTAINER);
    const { status, output } = project.check('commit');
    assert.equal(status, 0, output);
    assert.deepEqual(project.noted('computer.jsonl'), [], output);
    assert.ok(project.noted('image-runs.jsonl').includes('ruff'), output);
  });
}
