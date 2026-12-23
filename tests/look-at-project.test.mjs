import assert from 'node:assert/strict';
import test from 'node:test';
import { createProject } from './temporary-project.mjs';

test('finds the tools that a project already has', (t) => {
  const project = createProject(t, {
    'eslint.config.js': 'export default [];\n',
    '.prettierrc': '{}\n',
    'package.json': '{ "scripts": { "test": "node --test" } }\n',
    'src/start.js': 'export const start = 1;\n',
  });
  project.commit('Start');
  const { status, output } = project.runScript('look-at-project.mjs');
  assert.equal(status, 0, output);
  assert.match(output, /ESLint \(eslint\.config\.js\)/);
  assert.match(output, /Prettier \(\.prettierrc\)/);
  assert.match(output, /Protection against leaked secrets: gitleaks/);
});
