import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { createWithFiles, openEnvironment } from './environment-dashboard.mjs';

const OTHER = 'Other checks in the project';
const HOOK_TOOLS = 'What the hook tools run';
const BY_HAND = 'Runs only when someone starts it';
const sectionOf = (text, id) => text.split('<section ').find((part) => part.startsWith(`id="${id}"`)) ?? '';
const namesIn = (rows) => rows.map(({ name }) => name).sort();

function assertRow(row, summary, ...inBody) {
  assert.ok(row, `no row that says "${summary}" with ${inBody.join(' and ')}`);
  assert.equal(row.state, 'passed');
  assert.equal(row.summary, summary);
  for (const part of inBody) {
    assert.ok(row.body.includes(part), `"${part}" is not in the details: ${row.body}`);
  }
}

test('scripts of every package.json that check the code are shown after the known tools', async (t) => {
  const checks = ['lint:css', 'type-check', 'db_validate', 'audit.deps', 'all/fmt', 'Check links', 'format', 'verify'];
  const others = ['latest', 'checkout', 'contest', 'testing', 'build'];
  const scripts = Object.fromEntries([...checks, ...others].map((name) => [name, `node scripts/run.mjs ${name}`]));
  const project = createWithFiles(t, {
    'src/start.js': 'export const start = 1;\n',
    'package.json': { scripts, devDependencies: { eslint: '^9.0.0' } },
    'packages/web/package.json': { scripts: { 'test:web': 'node web.mjs' } },
  });
  const { find, inGroup, text } = await openEnvironment(t, project);
  assert.deepEqual(namesIn(inGroup(OTHER)), [...checks, 'test:web'].sort());
  assertRow(find(OTHER, 'lint:css'), BY_HAND, 'node scripts/run.mjs lint:css', 'package.json');
  assertRow(find(OTHER, 'test:web'), BY_HAND, 'node web.mjs', 'packages/web/package.json');
  assert.ok(sectionOf(text, 'tools').split(OTHER)[0].includes('Lint, JavaScript and TypeScript'));
});

test('targets of a Makefile and recipes of a justfile that check the code are shown', async (t) => {
  const project = createWithFiles(t, {
    Makefile: 'NODE := node\n.PHONY: lint build\nlint: build\n\t$(NODE) lint.mjs\nbuild:\n\techo built\n',
    justfile: 'runner := "node"\n\ntypecheck filter="":\n    {{runner}} types.mjs\n\nserve:\n    node .\n',
  });
  const { find, inGroup } = await openEnvironment(t, project);
  assert.deepEqual(namesIn(inGroup(OTHER)), ['lint', 'typecheck']);
  assertRow(find(OTHER, 'lint'), BY_HAND, 'lint.mjs', 'Makefile');
  assertRow(find(OTHER, 'typecheck'), BY_HAND, 'types.mjs', 'justfile');
});

test('steps of GitHub workflows that check the code are shown, also over several lines', async (t) => {
  const project = createWithFiles(t, {
    '.github/workflows/ci.yml':
      'name: CI\non: [push]\njobs:\n  one:\n    runs-on: ubuntu-latest\n    steps:\n' +
      '      - uses: actions/checkout@v4\n      - name: Verify links\n        run: |\n          node first.mjs\n' +
      '          node second.mjs\n      - name: Build\n        run: node build.mjs\n',
    '.github/workflows/more.yaml':
      'on: push\njobs:\n  two:\n    runs-on: ubuntu-latest\n    steps:\n      - run: "node spell.mjs"\n' +
      "        name: 'Check spelling'\n",
  });
  const { find, inGroup } = await openEnvironment(t, project);
  assert.deepEqual(namesIn(inGroup(OTHER)), ['Check spelling', 'Verify links']);
  assertRow(
    find(OTHER, 'Verify links'),
    'Runs on GitHub, in .github/workflows/ci.yml',
    'node first.mjs\nnode second.mjs',
  );
  assertRow(find(OTHER, 'Check spelling'), 'Runs on GitHub, in .github/workflows/more.yaml', 'node spell.mjs');
});

test('commands that start a known tool or only another script are not shown', async (t) => {
  const known = { lint: 'eslint .', test: 'vitest run', 'check:secrets': 'gitleaks dir .' };
  const again = { 'check:again': 'npm run check:own', 'verify:again': 'pnpm run check:own' };
  const own = { 'check:own': 'node own.mjs', 'check:both': 'npm run check:own && node more.mjs' };
  const project = createWithFiles(t, {
    'src/start.ts': 'export const start = 1;\n',
    'package.json': { scripts: { ...known, ...again, ...own } },
    Makefile: 'types:\n\ttsc --noEmit\n',
    '.github/workflows/ci.yml':
      'on: push\njobs:\n  one:\n    runs-on: ubuntu-latest\n    steps:\n      - name: Lint\n        run: eslint .\n',
  });
  const { inGroup } = await openEnvironment(t, project);
  assert.deepEqual(namesIn(inGroup(OTHER)), ['check:both', 'check:own']);
});

test('the commands of Lefthook are shown in the section about hooks', async (t) => {
  const project = createWithFiles(t, {
    'lefthook.yml':
      'pre-commit:\n  parallel: true\n  commands:\n    style:\n      glob: "*.js"\n      run: eslint {staged_files}\n' +
      'commit-msg:\n  scripts:\n    "message.sh":\n      runner: bash\npre-push:\n  jobs:\n    - name: packages\n' +
      '      run: |\n        node one.mjs\n        node two.mjs\n',
  });
  const { find, inGroup, text } = await openEnvironment(t, project);
  assert.deepEqual(namesIn(inGroup(HOOK_TOOLS)), ['message.sh', 'packages', 'style']);
  assertRow(find(HOOK_TOOLS, 'style'), 'Runs at pre-commit', 'eslint {staged_files}', 'lefthook.yml');
  assertRow(find(HOOK_TOOLS, 'message.sh'), 'Runs at commit-msg', 'lefthook.yml');
  assertRow(find(HOOK_TOOLS, 'packages'), 'Runs at pre-push', 'node one.mjs\nnode two.mjs', 'lefthook.yml');
  const section = sectionOf(text, 'hooks');
  assert.ok(section.indexOf(HOOK_TOOLS) > section.indexOf('Tools that set up git hooks'));
});

test('each pre-commit hook shows its repository and its stage', async (t) => {
  const repo = 'https://github.com/pre-commit/pre-commit-hooks';
  const hooks =
    '  - id: check-yaml\n  - id: check-json\n    stages: [pre-push]\n  - id: check-toml\n    stages:\n      - manual\n';
  const config = (first) => `${first}repos:\n- repo: ${repo}\n  rev: v5.0.0\n  hooks:\n${hooks}`;
  const usual = await openEnvironment(t, createWithFiles(t, { '.pre-commit-config.yaml': config('') }));
  assertRow(usual.find(HOOK_TOOLS, 'check-yaml'), 'Runs at pre-commit', repo, '.pre-commit-config.yaml');
  assertRow(usual.find(HOOK_TOOLS, 'check-json'), 'Runs at pre-push', repo);
  assertRow(usual.find(HOOK_TOOLS, 'check-toml'), 'Runs at manual', repo);
  const changed = config('default_stages: [commit-msg]\n');
  const other = await openEnvironment(t, createWithFiles(t, { '.pre-commit-config.yaml': changed }));
  assertRow(other.find(HOOK_TOOLS, 'check-yaml'), 'Runs at commit-msg', repo);
  assertRow(other.find(HOOK_TOOLS, 'check-json'), 'Runs at pre-push', repo);
});

test('the commands of simple-git-hooks and lint-staged in package.json are shown', async (t) => {
  const project = createWithFiles(t, {
    'package.json': {
      'simple-git-hooks': { 'pre-push': 'node push.mjs' },
      'lint-staged': { '*.css': 'node styles.mjs', '*.md': ['node words.mjs', 'node links.mjs'] },
    },
  });
  const { inGroup } = await openEnvironment(t, project);
  const rows = inGroup(HOOK_TOOLS);
  assert.equal(rows.length, 4);
  const rowWith = (command) => rows.find(({ body }) => body.includes(command));
  assertRow(rowWith('node push.mjs'), 'Runs at pre-push', 'package.json');
  assertRow(rowWith('node styles.mjs'), 'Runs when lint-staged starts, for *.css', 'package.json');
  assertRow(rowWith('node words.mjs'), 'Runs when lint-staged starts, for *.md', 'package.json');
  assertRow(rowWith('node links.mjs'), 'Runs when lint-staged starts, for *.md', 'package.json');
});

test('a group without rows is not there', async (t) => {
  const hooksOnly = createWithFiles(t, { 'package.json': { 'simple-git-hooks': { 'pre-push': 'node push.mjs' } } });
  const first = await openEnvironment(t, hooksOnly);
  assert.ok(first.text.includes(HOOK_TOOLS));
  assert.ok(!first.text.includes(OTHER));
  const scriptsOnly = createWithFiles(t, { 'package.json': { scripts: { check: 'node check.mjs' } } });
  const second = await openEnvironment(t, scriptsOnly);
  assert.ok(second.text.includes(OTHER));
  assert.ok(!second.text.includes(HOOK_TOOLS));
});

test('a file that cannot be read has its own row, and the other files are still shown', async (t) => {
  const project = createWithFiles(t, {
    'package.json': { scripts: { check: 'node check.mjs' } },
    'packages/bad/package.json': '{ "scripts": ',
    '.github/workflows/broken.yml': 'jobs:\n  one:\n    steps:\n      - name: Lint\n        run: "node x\n',
    '.github/workflows/good.yml': 'jobs:\n  one:\n    steps:\n      - name: Test\n        run: node t.mjs\n',
    'lefthook.yml': 'pre-commit:\n  commands:\n    lint:\n      run: [node x.mjs\n',
    '.pre-commit-config.yaml': 'repos:\n- repo: local\n  hooks:\n  - id: own-check\n    entry: node o.mjs\n',
  });
  const { rows, find } = await openEnvironment(t, project);
  const added = rows.filter(({ group }) => group === OTHER || group === HOOK_TOOLS);
  for (const file of ['packages/bad/package.json', 'broken.yml', 'lefthook.yml']) {
    const found = added.filter(({ name }) => name.endsWith(file));
    const states = found.map(({ state }) => state);
    assert.deepEqual(states, ['warned'], file);
  }
  assert.ok(find(OTHER, 'check'));
  assert.ok(find(OTHER, 'Test'));
  assert.ok(find(HOOK_TOOLS, 'own-check'));
});

test('text from the files is escaped, secrets are hidden and long commands are cut', async (t) => {
  const long = Array.from({ length: 6000 }, (_, number) => `          echo line-${number}-of-many`);
  const project = createWithFiles(t, {
    'package.json': { scripts: { 'check <b>': 'curl --password word-one https://example.com "<img src=x>"' } },
    '.lefthook.yml': 'pre-push:\n  commands:\n    "<i>send</i>":\n      run: API_TOKEN=word-two node s.mjs\n',
    '.github/workflows/ci.yml': `jobs:\n  one:\n    steps:\n      - name: Test\n        run: |\n${long.join('\n')}\n`,
  });
  const { find, text } = await openEnvironment(t, project);
  assert.doesNotMatch(text, /word-one|word-two|<img src=x>|<i>send|check <b>/);
  assertRow(find(OTHER, 'check <b>'), BY_HAND, '<img src=x>', '(hidden)');
  assertRow(find(HOOK_TOOLS, '<i>send</i>'), 'Runs at pre-push', 'API_TOKEN=(hidden) node s.mjs', '.lefthook.yml');
  const cut = find(OTHER, 'Test');
  const place = 'Runs on GitHub, in .github/workflows/ci.yml';
  assertRow(cut, place, 'line-0-of-many', '(only the first part is shown here)');
  assert.ok(!cut.body.includes('line-5999-of-many'));
});

test('only files that git knows are read, and nothing in them is started', async (t) => {
  const project = createWithFiles(t, {
    '.gitignore': 'private/\n',
    Makefile: 'STARTED := $(shell touch started)\ncheck:\n\ttouch started\n',
  });
  project.write('private/package.json', JSON.stringify({ scripts: { 'lint:private': 'node private.mjs' } }));
  const { inGroup } = await openEnvironment(t, project);
  assert.deepEqual(namesIn(inGroup(OTHER)), ['check']);
  assert.equal(existsSync(join(project.folder, 'started')), false);
});
