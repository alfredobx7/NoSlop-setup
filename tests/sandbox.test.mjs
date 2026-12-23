import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { sandboxSettings } from '../skills/noslop-setup/scripts/sandbox-choice.mjs';
import { withCommands } from '../skills/noslop-setup/templates/shared/checks/sandbox/commands.mjs';
import { readSettings } from '../skills/noslop-setup/templates/shared/checks/settings.mjs';
import { createProject } from './temporary-project.mjs';
import {
  addChecks,
  answerUntil,
  createAgreedProject,
  createGreenProject,
  createNewProject,
  flow,
} from './walk-the-flow.mjs';

const hasDocker =
  spawnSync('docker', ['info', '--format', '{{.OSType}}'], { encoding: 'utf8' }).stdout?.trim() === 'linux';
const needsDocker = { skip: hasDocker ? false : 'Docker is not running on this computer' };
const SETTINGS = { sandbox: { program: 'docker', image: 'node:22-slim' }, mostSeconds: 120 };
const settingsOf = (project) => JSON.parse(project.read('checks/settings.json'));

test('needs an answer about the sandbox, and shows the choices', (t) => {
  const project = createNewProject(t);
  answerUntil(project, 'choices');
  assert.match(flow(project, 'status').output, /docker: recommended[\s\S]*podman:[\s\S]*none:/);
  const consent = ['done', 'consent', '--answer', 'Yes', '--hooks', 'none', '--agents', 'none'];
  for (const wrong of [[], ['--sandbox', 'unknown']]) {
    const { status, output } = flow(project, ...consent, ...wrong);
    assert.equal(status, 1);
    assert.match(output, /docker, podman, none/);
  }
  assert.equal(flow(project, ...consent, '--sandbox', 'none').status, 0);
  assert.doesNotMatch(flow(project, 'status').output, /\] sandbox/);
});

test('says the risk once when the user wants no sandbox', (t) => {
  const project = createGreenProject(t);
  assert.equal(settingsOf(project).sandbox, undefined);
  flow(project, 'done', 'trial');
  const { status, output } = flow(project, 'done', 'report', '--text', 'All is set up');
  assert.equal(status, 0, output);
  assert.match(output, /environment is ready/);
  assert.equal(output.match(/sandbox: a test/g).length, 1);
});

test('writes the sandbox that the user chose, and changes it later', (t) => {
  const project = createAgreedProject(t, { 'package-lock.json': '{}\n' }, { hooks: 'none', sandbox: 'docker' });
  addChecks(project, '--sandbox-setup', 'apt-get install -y git');
  const { image, ...rest } = settingsOf(project).sandbox;
  assert.match(image, /node:\d+-slim$/);
  assert.deepEqual(rest, { program: 'docker', install: 'npm ci', setup: 'apt-get install -y git' });
  const before = settingsOf(project).sandbox;
  addChecks(project);
  assert.deepEqual(settingsOf(project).sandbox, before);
  assert.match(flow(project, 'status').output, /\] sandbox/);
  assert.equal(flow(project, 'sandbox', '--use', 'podman').status, 1);
  assert.equal(flow(project, 'sandbox', '--use', 'podman', '--answer', 'Podman instead').status, 0);
  assert.deepEqual(settingsOf(project).sandbox, { image, ...rest, program: 'podman' });
  assert.equal(flow(project, 'sandbox', '--use', 'none', '--answer', 'No sandbox').status, 0);
  assert.equal(settingsOf(project).sandbox, null);
});

test('picks the image from the lock file, and refuses settings that could change the recipe', (t) => {
  const project = createProject(t, { 'uv.lock': '' });
  assert.match(sandboxSettings(project.folder, 'docker').image, /uv/);
  const settings = (sandbox) =>
    readSettings(JSON.stringify({ tools: ['gitleaks'], tests: { all: 'x', file: ['x'] }, sandbox }));
  assert.equal(settings({ program: 'docker', image: 'node:22' }).sandbox.image, 'node:22');
  for (const wrong of [{ image: 'node:22' }, { program: 'sh', image: 'a' }, { program: 'docker', image: 'a\nRUN b' }]) {
    assert.throws(() => settings(wrong), /"sandbox"/);
  }
});

test('finds the installed Python tools in the sandbox', needsDocker, async (t) => {
  const project = createProject(t, {
    'requirements.txt': 'pytest==8.4.2\n',
    'test_one.py': 'def test_one():\n    pass\n',
  });
  const settings = { ...SETTINGS, sandbox: sandboxSettings(project.folder, 'docker') };
  await withCommands(settings, { folder: project.folder, files: ['requirements.txt'] }, async (commands) => {
    assert.equal((await commands.run('pytest')).exitCode, 0);
  });
});

test('installs pnpm in an image that has no corepack', needsDocker, async (t) => {
  const files = {
    'package.json': '{"private":true,"scripts":{"test":"echo tested"}}\n',
    'pnpm-lock.yaml': "lockfileVersion: '9.0'\n\nimporters:\n\n  .: {}\n",
  };
  const project = createProject(t, files);
  const sandbox = sandboxSettings(project.folder, 'docker', { image: 'node:26-slim' });
  await withCommands(
    { ...SETTINGS, sandbox },
    { folder: project.folder, files: Object.keys(files) },
    async (commands) => {
      const { exitCode, stdout, stderr } = await commands.run('pnpm test');
      assert.equal(exitCode, 0, stdout + stderr);
    },
  );
});

test('proves the sandbox before the lock file is committed', needsDocker, (t) => {
  const project = createNewProject(t);
  answerUntil(project, 'consent', { hooks: 'none', agents: 'none', sandbox: 'docker' });
  project.git('switch', '--quiet', '--create', 'setup');
  flow(project, 'done', 'branch');
  project.write('package.json', '{"name":"one","version":"1.0.0"}\n');
  project.write('package-lock.json', '{"name":"one","version":"1.0.0","lockfileVersion":3,"packages":{}}\n');
  addChecks(project);
  assert.equal(settingsOf(project).sandbox.install, 'npm ci');
  flow(project, 'done', 'checks');
  const { status, output } = flow(project, 'done', 'sandbox');
  assert.equal(status, 0, output);
});

test('refuses a sandbox that an own version of a check would go around', (t) => {
  const project = createAgreedProject(t, {}, { hooks: 'none', agents: 'none', sandbox: 'docker' });
  project.git('switch', '--quiet', '--create', 'setup');
  flow(project, 'done', 'branch');
  addChecks(project);
  for (const file of ['checks/run-checks.mjs', 'checks/own-checks.mjs', 'checks/proof.mjs']) {
    const ours = project.read(file);
    project.write(file, ours.replace(/^import \{ withCommands \}.*$/m, "import { run } from './process.mjs';"));
    const { status, output } = flow(project, 'done', 'checks');
    assert.equal(status, 1);
    assert.ok(output.includes(`not used by ${file},`), output);
    project.write(file, ours);
  }
  assert.equal(flow(project, 'done', 'checks').status, 0);
});

test('accepts an own version of a check that uses the sandbox, in every way to write it', (t) => {
  const styles = [
    'import { withCommands } from "./sandbox/commands.mjs"',
    "import {\n  withCommands as inside,\n} from './sandbox/commands.mjs';",
  ];
  for (const style of styles) {
    const project = createAgreedProject(t, {}, { hooks: 'none', agents: 'none', sandbox: 'docker' });
    project.git('switch', '--quiet', '--create', 'setup');
    flow(project, 'done', 'branch');
    addChecks(project);
    const file = 'checks/run-checks.mjs';
    project.write(file, project.read(file).replace(/^import \{ withCommands \}.*$/m, style));
    const { output } = flow(project, 'done', 'checks');
    assert.doesNotMatch(output, /sandbox is not used/);
  }
});

test('proves the sandbox again when the user changes it', needsDocker, (t) => {
  const project = createAgreedProject(t, {}, { hooks: 'none', agents: 'none', sandbox: 'docker' });
  project.git('switch', '--quiet', '--create', 'setup');
  flow(project, 'done', 'branch');
  addChecks(project);
  flow(project, 'done', 'checks');
  assert.equal(flow(project, 'done', 'sandbox').status, 0);
  flow(project, 'sandbox', '--use', 'docker', '--answer', 'Still Docker');
  assert.match(flow(project, 'status').output, /\[x\] sandbox/);
  flow(project, 'sandbox', '--use', 'podman', '--answer', 'Podman instead');
  assert.doesNotMatch(flow(project, 'status').output, /\[x\] sandbox/);
});

test('proves the sandbox that is in the project, not the one of the skill', needsDocker, (t) => {
  const project = createAgreedProject(t, {}, { hooks: 'none', agents: 'none', sandbox: 'docker' });
  project.git('switch', '--quiet', '--create', 'setup');
  flow(project, 'done', 'branch');
  addChecks(project);
  assert.equal(flow(project, 'done', 'checks').status, 0);
  const file = 'checks/sandbox/container.mjs';
  project.write(file, project.read(file).replace("'--network=none',", ''));
  const { status, output } = flow(project, 'done', 'sandbox');
  assert.equal(status, 1);
  assert.match(output, /not closed/);
});

test('a whole project becomes green in the sandbox, and its own check may not change files', needsDocker, (t) => {
  const project = createGreenProject(
    t,
    { hooks: 'none', agents: 'none', sandbox: 'docker' },
    '--own-check',
    'Own lint=test ! -e src-bad.txt',
  );
  const trial = flow(project, 'done', 'trial', '--error', 'Own lint|src-bad.txt|wrong');
  assert.equal(trial.status, 0, trial.output);
  const settings = settingsOf(project);
  const ownChecks = [{ name: 'Writes', command: 'echo more >> tests/adds.test.mjs' }];
  project.write('checks/settings.json', JSON.stringify({ ...settings, ownChecks }));
  project.commit('Add a check that writes');
  assert.match(project.runInProject('checks/check.mjs').output, /changed files|changed tests\/adds/);
});
