import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { createProject } from './temporary-project.mjs';

const PACKAGE = dirname(createRequire(import.meta.url).resolve('@ast-grep/cli/package.json'));
const AST_GREP = join(PACKAGE, process.platform === 'win32' ? 'ast-grep.exe' : 'ast-grep');
const RULE = readFileSync(new URL('../checks/rules/one-way-to-find-tools.yml', import.meta.url), 'utf8');
const FOLDER = 'skills/noslop-setup/scripts';

function isStopped(t, file, line) {
  const project = createProject(t, { 'sgconfig.yml': 'ruleDirs: [rules]\n', 'rules/rule.yml': RULE, [file]: line });
  const { status, stdout, stderr } = spawnSync(AST_GREP, ['scan'], { cwd: project.folder, encoding: 'utf8' });
  assert.ok([0, 1].includes(status), stderr);
  assert.equal(stdout.includes('readAreas()'), status === 1, stdout);
  return status === 1;
}

test('every way to import the search without the settings is stopped', (t) => {
  for (const line of [
    "import { findTools } from './find-tools.mjs';",
    "import { findTools as find } from './find-tools.mjs';",
    "import * as tools from './find-tools.mjs';",
    "export { findTools } from './find-tools.mjs';",
    "export * from './find-tools.mjs';",
    "const tools = await import('./find-tools.mjs');",
  ]) {
    assert.equal(isStopped(t, `${FOLDER}/new.mjs`, `${line}\n`), true, line);
  }
});

test('the function that reads the settings may be used, and may use the search', (t) => {
  assert.equal(isStopped(t, `${FOLDER}/new.mjs`, "import { readAreas } from './tool-areas.mjs';\n"), false);
  assert.equal(isStopped(t, `${FOLDER}/new.mjs`, "import { withoutComments } from './find-tools.mjs';\n"), false);
  assert.equal(isStopped(t, `${FOLDER}/tool-areas.mjs`, "import { findTools } from './find-tools.mjs';\n"), false);
});
