import assert from 'node:assert/strict';
import test from 'node:test';
import { createProject } from './temporary-project.mjs';

const SETTINGS = {
  base: 'main',
  tools: ['biome'],
  tests: { all: 'node --test', file: ['node', '--test'] },
  mostCodeLines: 10,
};
const linesOfCode = (count) => 'export const one = 1;\n'.repeat(count);

function sizeOf(t, lines, variables = {}) {
  const project = createProject(t);
  project.write('checks/settings.json', JSON.stringify(SETTINGS));
  project.commit('Start');
  project.git('switch', '--quiet', '--create', 'change');
  project.write('src/large.js', linesOfCode(lines));
  project.commit('Change');
  return project.runCheck('pr-size.mjs', variables);
}

test('a large pull request gives a warning with its largest files, and is not stopped', (t) => {
  const { status, output } = sizeOf(t, 11, { GITHUB_ACTIONS: undefined });
  assert.equal(status, 0, output);
  assert.match(output, /changes 11 lines of code/);
  assert.match(output, /11 {2}src\/large\.js/);
  assert.doesNotMatch(output, /::/);
});

test('on GitHub the warning is shown on the pull request', (t) => {
  const { status, output } = sizeOf(t, 11, { GITHUB_ACTIONS: 'true' });
  assert.equal(status, 0, output);
  assert.match(output, /^::warning title=/);
});

test('a pull request within the limit gives no warning', (t) => {
  const { status, output } = sizeOf(t, 10, { GITHUB_ACTIONS: 'true' });
  assert.equal(status, 0, output);
  assert.doesNotMatch(output, /::warning/);
});

test('settings that cannot be read still stop the check', (t) => {
  const project = createProject(t);
  project.write('checks/settings.json', '{');
  project.commit('Start');
  assert.equal(project.runCheck('pr-size.mjs', {}).status, 2);
});
