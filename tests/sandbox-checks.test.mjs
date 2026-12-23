import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { withCopyOf } from '../skills/noslop-setup/templates/shared/checks/code-copy.mjs';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { runOwnCheck } from '../skills/noslop-setup/templates/shared/checks/own-checks.mjs';
import { checkProof } from '../skills/noslop-setup/templates/shared/checks/proof.mjs';
import { withCommands } from '../skills/noslop-setup/templates/shared/checks/sandbox/commands.mjs';
import { readSettings } from '../skills/noslop-setup/templates/shared/checks/settings.mjs';
import { createProject } from './temporary-project.mjs';
import { createGreenProject } from './walk-the-flow.mjs';

const hasDocker =
  spawnSync('docker', ['info', '--format', '{{.OSType}}'], { encoding: 'utf8' }).stdout?.trim() === 'linux';
const needsDocker = { skip: hasDocker ? false : 'Docker is not running on this computer' };
const SANDBOX = { program: 'docker', image: 'node:22-slim' };

test('refuses a sandbox in the settings that could change the recipe', () => {
  const settings = (sandbox) =>
    readSettings(JSON.stringify({ tools: ['gitleaks'], tests: { all: 'x', file: ['x'] }, sandbox }));
  assert.equal(settings(SANDBOX).sandbox.image, 'node:22-slim');
  for (const wrong of [{ image: 'node:22' }, { program: 'sh', image: 'a' }, { program: 'docker', image: 'a\nRUN b' }]) {
    assert.throws(() => settings(wrong), /"sandbox"/);
  }
});

const saveSettings = (project, more) => {
  const settings = JSON.parse(project.read('checks/settings.json'));
  project.write('checks/settings.json', JSON.stringify({ ...settings, ...more }));
  project.commit('Change the settings');
};

test('the whole check runs in the sandbox, and finds an own check that changes files', needsDocker, (t) => {
  const project = createGreenProject(t);
  const isInside = 'test "$(id -u)" = 1000 && test -d /project';
  const tests = { all: `${isInside} && node --test`, file: ['node', '--test'] };
  saveSettings(project, {
    sandbox: SANDBOX,
    build: isInside,
    tests,
    ownChecks: [{ name: 'Reads', command: isInside }],
  });
  const green = project.runInProject('checks/check.mjs');
  assert.equal(green.status, 0, green.output);
  saveSettings(project, { ownChecks: [{ name: 'Writes', command: 'echo more >> tests/adds.test.mjs' }] });
  assert.match(project.runInProject('checks/check.mjs').output, /changed files|changed tests\/adds/);
});

test('the old code runs with the packages of today, and without the new lists', needsDocker, async (t) => {
  const project = createProject(t, { 'src/one.mjs': 'export const one = 1;\n' });
  project.commit('Old code without packages');
  const base = project.git('rev-parse', 'HEAD');
  project.write('package-lock.json', '{}\n');
  project.write('src/one.mjs', 'export const one = 2;\n');
  project.write('one.test.mjs', "import 'added';\nimport test from 'node:test';\ntest('always passes', () => {});\n");
  project.write(
    'two.test.mjs',
    "import 'added';\nimport { existsSync } from 'node:fs';\nif (!existsSync('package-lock.json')) throw new Error('The old code has no list');\n",
  );
  project.commit('Add a package');
  const install = 'test -f package-lock.json && mkdir -p node_modules/added && echo "" > node_modules/added/index.js';
  const tests = { all: 'node --test', file: ['node', '--test'] };
  const settings = readSettings(JSON.stringify({ tools: ['gitleaks'], tests, sandbox: { ...SANDBOX, install } }));
  const repository = new Repository(project.folder);
  const changes = repository.changesSince(base, { includeUncommitted: false });
  const files = repository.filesIn('HEAD');
  const { state, proofs } = await withCopyOf(repository, 'HEAD', [], (folder) =>
    withCommands(settings, { folder, files }, (commands) =>
      checkProof({ repository, settings, folder, base, commands }, changes, null),
    ),
  );
  assert.equal(state, 'failed');
  const problems = Object.fromEntries(proofs.map(({ file, problem }) => [file, problem]));
  assert.match(problems['one.test.mjs'], /passes without the change/);
  assert.equal(problems['two.test.mjs'], null);
});

const PNPM_LOCK = "lockfileVersion: '9.0'\n\nimporters:\n\n  .: {}\n";
const inDevEngines = (version) => ({ devEngines: { packageManager: { name: 'pnpm', version, onFail: 'error' } } });
const PACKAGE_MANAGERS = {
  'pnpm 10 to a newer 10': [{ packageManager: 'pnpm@10.11.0' }, { packageManager: 'pnpm@10.12.1' }],
  'pnpm 10 to 11': [{ packageManager: 'pnpm@10.11.0' }, { packageManager: 'pnpm@11.1.0' }],
  'pnpm 11 to a newer 11': [{ packageManager: 'pnpm@11.0.0' }, { packageManager: 'pnpm@11.1.0' }],
  'the same version in devEngines': [inDevEngines('10.12.1'), inDevEngines('10.12.1')],
  'another version in devEngines': [inDevEngines('10.11.0'), inDevEngines('10.12.1')],
  'a version that was added': [{}, { packageManager: 'pnpm@10.12.1' }],
  'a version that was added in devEngines': [{}, inDevEngines('10.12.1')],
  'a version that was removed': [{ packageManager: 'pnpm@10.11.0' }, {}],
};

for (const [name, [old, today]] of Object.entries(PACKAGE_MANAGERS)) {
  test(`the old code runs with the package manager of today: ${name}`, needsDocker, async (t) => {
    const packageJson = (versions) =>
      JSON.stringify({ private: true, scripts: { lint: 'test ! -e src/bad.mjs' }, ...versions });
    const project = createProject(t, { 'package.json': packageJson(old), 'pnpm-lock.yaml': PNPM_LOCK });
    project.commit('Old code');
    const base = project.git('rev-parse', 'HEAD');
    project.write('package.json', packageJson(today));
    project.write('src/bad.mjs', 'export const bad = 1;\n');
    project.write('one.test.mjs', "import test from 'node:test';\ntest('always passes', () => {});\n");
    project.commit('New code');
    const tests = { all: 'pnpm test', file: ['pnpm', 'exec', 'node', '--test'] };
    const sandbox = { ...SANDBOX, setup: 'corepack enable', install: 'pnpm install --frozen-lockfile' };
    const settings = readSettings(JSON.stringify({ tools: ['gitleaks'], tests, sandbox }));
    const repository = new Repository(project.folder);
    const changes = repository.changesSince(base, { includeUncommitted: false });
    await withCopyOf(repository, 'HEAD', [], (folder) =>
      withCommands(settings, { folder, files: repository.filesIn('HEAD') }, async (commands) => {
        const context = { repository, settings, folder, base, commands };
        const proof = await checkProof(context, changes, null);
        assert.match(proof.proofs[0].problem ?? proof.output, /passes without the change/);
        const lint = await runOwnCheck(context, { name: 'Lint', command: 'pnpm lint' });
        assert.match(lint.summary, /passed before this change/, lint.output);
      }),
    );
    assert.equal(project.git('status', '--porcelain'), '');
  });
}
