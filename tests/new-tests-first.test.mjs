import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { createGreenProject } from './walk-the-flow.mjs';

const HALF = 'export const half = (number) => number / 2;\n';
const TESTS_SKIPPED = /Tests +SKIPPED +did not run, because an earlier check stopped/;
const PROOF_OK = /New tests prove the change +OK/;
const PROOF_STOPPED = /New tests prove the change +STOPPED/;
const ONE_FILE_AT_A_TIME = 'node --test --test-concurrency=1';

const testOf = (body, imports = '') =>
  `import assert from 'node:assert/strict';\nimport { existsSync, writeFileSync } from 'node:fs';\nimport test from 'node:test';\n${imports}test('works', async () => {\n${body}\n});\n`;

const testOfHalf = (body) => testOf(body, "import { half } from '../src/half.mjs';\n");

function createWithMain(t, { all = 'node --test', files = {}, settings = {} } = {}) {
  const project = createGreenProject(t);
  const before = JSON.parse(project.read('checks/settings.json'));
  const tests = { ...before.tests, all };
  project.write('checks/settings.json', JSON.stringify({ ...before, ...settings, tests }));
  for (const [file, text] of Object.entries(files)) {
    project.write(file, text);
  }
  project.commit('Prepare the main branch');
  project.git('branch', '--force', 'main', 'HEAD');
  return project;
}

function checkNewTest(project, text) {
  project.write('src/half.mjs', HALF);
  project.write('tests/new.test.mjs', text);
  project.commit('Add half');
  return project.runInProject('checks/check.mjs');
}

test('a new test that passes on the old code stops the check before all the tests', (t) => {
  const { status, output } = checkNewTest(createWithMain(t), testOf(''));
  assert.equal(status, 1);
  assert.match(output, PROOF_STOPPED);
  assert.match(output, /passes without the change/);
  assert.match(output, TESTS_SKIPPED);
});

test('a new test that never finishes on the old code stops the check before all the tests', (t) => {
  const project = createWithMain(t, { settings: { mostMinutes: 0.1 } });
  const waitsForever = testOf(
    "if (!existsSync('src/half.mjs')) await once(createServer().listen(0, '127.0.0.1'), 'close');",
    "import { once } from 'node:events';\nimport { createServer } from 'node:net';\n",
  );
  const { status, output } = checkNewTest(project, waitsForever);
  assert.equal(status, 1);
  assert.match(output, /did not finish on the old code/);
  assert.match(output, TESTS_SKIPPED);
});

test('a new test runs once on the old code, then with all the tests, then alone', (t) => {
  const project = createWithMain(t);
  const runs = join(project.folder, '.git', 'runs.txt');
  const { status, output } = checkNewTest(
    project,
    testOf(
      `const isNew = existsSync('src/half.mjs');\nappendFileSync(${JSON.stringify(runs)}, isNew ? 'new ' : 'old ');\nassert.ok(isNew);`,
      "import { appendFileSync } from 'node:fs';\n",
    ),
  );
  assert.equal(status, 0, output);
  assert.match(output, PROOF_OK);
  assert.match(output, /Tests +OK +exit code 0/);
  assert.equal(project.read('.git/runs.txt'), 'old new new ');
});

test('a new test that fails with the change is stopped by all the tests', (t) => {
  const { status, output } = checkNewTest(createWithMain(t), testOfHalf("assert.equal(half(4), 3, 'half of four');"));
  assert.equal(status, 1);
  assert.match(output, /Tests +STOPPED[\s\S]*half of four/);
  assert.match(output, /New tests prove the change +SKIPPED/);
});

const FILES_LEFT_BEHIND = {
  'does not turn a red old test green': { needs: true, status: 1, answer: /Tests +STOPPED/ },
  'does not turn a green old test red': { needs: false, status: 0, answer: PROOF_OK },
};

for (const [name, { needs, status, answer }] of Object.entries(FILES_LEFT_BEHIND)) {
  test(`a file that a new test leaves behind ${name}`, (t) => {
    const oldTest = testOf(`assert.equal(existsSync('left.json'), ${needs});`);
    const project = createWithMain(t, { all: ONE_FILE_AT_A_TIME, files: { 'tests/first.test.mjs': oldTest } });
    const check = checkNewTest(project, testOfHalf("writeFileSync('left.json', '{}');\nassert.equal(half(4), 2);"));
    assert.equal(check.status, status, check.output);
    assert.match(check.output, answer);
  });
}

test('a new test may need a file that the command for all the tests makes', (t) => {
  const make = "import { writeFileSync } from 'node:fs';\nwriteFileSync('made.json', '{}');\n";
  const project = createWithMain(t, { all: 'node make.mjs && node --test', files: { 'make.mjs': make } });
  const { status, output } = checkNewTest(
    project,
    testOfHalf("assert.ok(existsSync('made.json'));\nassert.equal(half(4), 2);"),
  );
  assert.equal(status, 0, output);
  assert.match(output, PROOF_OK);
});
