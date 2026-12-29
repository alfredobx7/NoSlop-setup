import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { createProject } from './temporary-project.mjs';

const PACKAGE = dirname(createRequire(import.meta.url).resolve('@ast-grep/cli/package.json'));
const AST_GREP = join(PACKAGE, process.platform === 'win32' ? 'ast-grep.exe' : 'ast-grep');
const RULE = readFileSync(new URL('../checks/rules/one-way-to-start-tools.yml', import.meta.url), 'utf8');

function isStopped(t, file, line) {
  const project = createProject(t, { 'sgconfig.yml': 'ruleDirs: [rules]\n', 'rules/rule.yml': RULE, [file]: line });
  const { status, stdout, stderr } = spawnSync(AST_GREP, ['scan'], { cwd: project.folder, encoding: 'utf8' });
  assert.ok([0, 1].includes(status), stderr);
  assert.equal(stdout.includes('withCommands()'), status === 1, stdout);
  return status === 1;
}

test('a tool of the project cannot be started without the place that the user chose', (t) => {
  assert.equal(isStopped(t, 'checks/new.mjs', "await runTool('ruff', folder);\n"), true);
  assert.equal(isStopped(t, 'checks/new.mjs', "import { findTool } from './tool-places.mjs';\n"), true);
  assert.equal(isStopped(t, 'checks/new.mjs', "export { findTool } from './tool-places.mjs';\n"), true);
});

test('a tool with a place may start, and the computer is one of the places', (t) => {
  assert.equal(isStopped(t, 'checks/new.mjs', "await runTool('ruff', folder, { place });\n"), false);
  const line = "import { findTool } from '../tool-places.mjs';\n";
  assert.equal(isStopped(t, 'checks/sandbox/computer.mjs', line), false);
});
