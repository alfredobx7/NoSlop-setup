import assert from 'node:assert/strict';
import { readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { withCopyOf } from '../skills/noslop-setup/templates/shared/checks/code-copy.mjs';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { runTool } from '../skills/noslop-setup/templates/shared/checks/tools.mjs';
import { createProject } from './temporary-project.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const RULE = 'checks/rules/one-way-to-check-out.yml';
const CODE = 'export const one = 1;\nexport const two = 2;\n';
const FOR_WINDOWS = 'echo one\r\necho two\r\n';

function readCopy(project, files) {
  const read = (copy) => files.map((file) => readFileSync(join(copy, file), 'utf8'));
  return withCopyOf(new Repository(project.folder), 'HEAD', [], read);
}

for (const [name, value] of [
  ['core.autocrlf', 'true'],
  ['core.eol', 'crlf'],
]) {
  test(`the checks read the lines as they are committed when git has ${name}=${value}`, async (t) => {
    const project = createProject(t, {
      'src/one.js': CODE,
      '.gitattributes': name === 'core.eol' ? '* text=auto\n' : '',
    });
    project.git('config', name, value);
    project.commit('One');
    assert.deepEqual(await readCopy(project, ['src/one.js']), [CODE]);
  });
}

test('the project can still ask for the line endings of Windows for one file', async (t) => {
  const project = createProject(t, { 'start.cmd': FOR_WINDOWS, '.gitattributes': '*.cmd text eol=crlf\n' });
  project.commit('Start');
  assert.deepEqual(await readCopy(project, ['start.cmd']), [FOR_WINDOWS]);
});

test('a lint rule stops every other way to check out files', async (t) => {
  const project = createProject(t, {
    'sgconfig.yml': 'ruleDirs:\n  - checks/rules\n',
    [RULE]: readFileSync(join(ROOT, RULE), 'utf8'),
    'checks/other.mjs': "repository.git('checkout-index', '--all');\n",
    'checks/code-copy.mjs': "repository.git('checkout-index', '--all');\n",
  });
  symlinkSync(join(ROOT, 'node_modules'), join(project.folder, 'node_modules'), 'junction');
  const { findings, problem } = await runTool('ast-grep', project.folder);
  assert.equal(problem, null);
  assert.deepEqual(
    findings.map(({ file }) => file),
    ['checks/other.mjs'],
  );
});
