import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { stepsFor } from '../skills/noslop-setup/scripts/flow/steps.mjs';
import { saveSetup } from '../skills/noslop-setup/scripts/flow/record.mjs';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { createAgreedProject } from './walk-the-flow.mjs';

const setupFile = '.git/noslop/setup.json';
const files = ['.claude/settings.json', '.codex/hooks.json'];

function install(t, mode, hooks = 'none') {
  const project = createAgreedProject(t, {}, { agents: 'all', sandbox: 'docker', hooks });
  const setup = JSON.parse(project.read(setupFile));
  const { consent } = setup.records;
  const id = randomUUID();
  consent.agentMode = mode;
  setup.records['agent-sandbox'] = { state: 'done', id };
  project.write(setupFile, JSON.stringify(setup));
  const receipt = {
    project: realpathSync.native(project.folder),
    agentTrial: 2,
    mode,
    agents: consent.agents,
    sandbox: 'docker',
  };
  project.write(`.noslop/private-tasks/verified-${id}.json`, JSON.stringify(receipt));
  const run = (script, ...args) => {
    const file = new URL(`../skills/noslop-setup/scripts/${script}.mjs`, import.meta.url);
    const result = spawnSync(process.execPath, [fileURLToPath(file), ...args], {
      cwd: project.folder,
      encoding: 'utf8',
      env: { ...process.env, HOME: project.folder, USERPROFILE: project.folder },
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
  };
  run(
    'add-checks',
    '--for',
    'web',
    '--tools',
    'gitleaks',
    '--tests',
    'node --test',
    '--test-file',
    'node --test',
    '--base',
    'main',
  );
  return { project, run, setup };
}

const input = (tool, command = 'node run.mjs') => ({
  hook_event_name: 'PreToolUse',
  tool_name: tool,
  tool_input: { command },
});

function guardAnswers(project, folder = '.') {
  return files.map((file) => {
    const entries = JSON.parse(project.read(file)).hooks.PreToolUse;
    const guards = entries.filter(({ matcher }) => !matcher || new RegExp(matcher).test('exec_command'));
    assert.equal(guards.length, 1);
    const judge = (tool, words) =>
      spawnSync(guards[0].hooks[0].command, {
        cwd: join(project.folder, folder),
        input: JSON.stringify(input(tool, words)),
        shell: true,
        encoding: 'utf8',
        env: { ...process.env, CLAUDE_PROJECT_DIR: '' },
      });
    assert.equal(judge('Bash', 'git status').stdout, '');
    const result = judge('exec_command', 'node run.mjs');
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  });
}

function checkGuard(project) {
  for (const answer of guardAnswers(project)) {
    const { permissionDecision, permissionDecisionReason } = JSON.parse(answer).hookSpecificOutput;
    assert.equal(permissionDecision, 'deny');
    assert.match(permissionDecisionReason, /work\.mjs/);
  }
}

for (const mode of ['sandbox', 'gatekeeper']) {
  test(`${mode} installs and verifies the host guard even without optional hooks`, (t) => {
    const { project, setup } = install(t, mode);
    assert.deepEqual(stepsFor(setup).slice(-2), ['report', 'agent-hooks']);
    finishAgentHooks(project);
    checkGuard(project);
    project.removeSetup();
    checkGuard(project);
  });

  test(`${mode} keeps the host guard when changing optional hooks and updating`, (t) => {
    const { project, run } = install(t, mode, 'no-bypass');
    finishAgentHooks(project);
    checkGuard(project);
    run('flow', 'hooks', '--off', 'no-bypass', '--answer', 'Remove only the optional hook');
    checkGuard(project);
    run('update-checks', '--keep');
    checkGuard(project);
  });
}

function finishAgentHooks(project) {
  const setup = JSON.parse(project.read(setupFile));
  setup.records['agent-hooks'] = { state: 'done' };
  saveSetup(new Repository(project.folder), setup);
}

test('hooks from an earlier setup let the agent finish the setup, and lock when the step agent-hooks is done', (t) => {
  const { project } = install(t, 'gatekeeper', 'no-bypass');
  const isStopped = (tool) => /"deny"/.test(project.runHook(input(tool)));
  assert.equal(isStopped('Bash'), false);
  assert.match(
    project.runHook({ ...input('Bash'), tool_input: { command: 'git commit --no-verify' } }),
    /goes around the git hooks/,
  );
  finishAgentHooks(project);
  assert.equal(isStopped('Bash'), true);
  assert.equal(isStopped('Write'), true);
});

test('the guard in the shared files lets the agent finish the first setup, and never opens again', (t) => {
  const { project } = install(t, 'gatekeeper');
  assert.deepEqual(guardAnswers(project), ['', '']);
  mkdirSync(join(project.folder, 'src'), { recursive: true });
  assert.deepEqual(guardAnswers(project, 'src'), ['', '']);
  const first = project.read(setupFile);
  finishAgentHooks(project);
  checkGuard(project);
  assert.equal(project.runScript('flow.mjs', 'start', '--again').status, 0);
  checkGuard(project);
  const { records } = JSON.parse(first);
  saveSetup(new Repository(project.folder), { ...JSON.parse(project.read(setupFile)), records });
  checkGuard(project);
  assert.match(project.runHook(input('Bash')), /"deny"/);
});

test('the guard in the shared files is locked without a setup that can be read', (t) => {
  const { project } = install(t, 'gatekeeper');
  const setup = JSON.parse(project.read(setupFile));
  const { consent, ...before } = setup.records;
  for (const text of ['{', '{}', JSON.stringify({ ...setup, records: before })]) {
    project.write(setupFile, text);
    checkGuard(project);
  }
});

test('a record that is damaged keeps the lock when the setup starts over', (t) => {
  const { project, setup } = install(t, 'gatekeeper');
  finishAgentHooks(project);
  project.write(setupFile, '{');
  assert.equal(project.runScript('flow.mjs', 'start', '--again').status, 0);
  saveSetup(new Repository(project.folder), { ...JSON.parse(project.read(setupFile)), records: setup.records });
  checkGuard(project);
});

test('the lock is gone when the user chooses to work without protection', (t) => {
  const { project } = install(t, 'gatekeeper');
  const repository = new Repository(project.folder);
  finishAgentHooks(project);
  const setup = JSON.parse(project.read(setupFile));
  const consent = { ...setup.records.consent, agentMode: 'local' };
  saveSetup(repository, { ...setup, records: { consent } });
  assert.equal(JSON.parse(project.read(setupFile)).locked, undefined);
});

test('direct edit and command hooks stop for protected and damaged setup records', (t) => {
  const { project } = install(t, 'sandbox', 'no-bypass');
  finishAgentHooks(project);
  for (const tool of ['Bash', 'PowerShell', 'apply_patch', 'Write', 'Edit', 'NotebookEdit']) {
    assert.match(project.runHook(input(tool)), /"deny"/);
  }
  project.write(setupFile, '{');
  assert.match(project.runHook(input('Bash')), /"deny"/);
  project.write('.git/config', '[broken');
  assert.match(project.runHook(input('PowerShell')), /"deny"/);
});

test('changing optional hooks cannot silently remove protection when the setup record is lost', (t) => {
  const { project } = install(t, 'sandbox', 'no-bypass');
  project.removeSetup();
  const result = project.runScript(
    'flow.mjs',
    'hooks',
    '--off',
    'no-bypass',
    '--answer',
    'Remove only the optional hook',
  );
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /agent mode/i);
  checkGuard(project);
});

test('the installed guard permits a private Windows source mount only when it is read-only', (t) => {
  const { project } = install(t, 'gatekeeper');
  const [{ hooks }] = JSON.parse(project.read(files[1])).hooks.PreToolUse;
  const source = '/c/Users/Operator/.noslop/private-tasks/source-A3a9zy';
  for (const [root, options, allowed] of [
    [source, 'ro,nosuid,nodev', true],
    [source, 'rw,nosuid,nodev', false],
    [`${source}other`, 'ro', false],
    ['/c/Users/Operator/project', 'ro', false],
  ]) {
    const mount = `80 72 0:32 ${root} /run/sandbox/source ${options} - virtiofs host rw`;
    const program = hooks[0].command.slice('node -e "'.length, -1);
    const result = spawnSync(
      process.execPath,
      [
        '-e',
        `
      const fs=require('node:fs');
      const read=fs.readFileSync;
      fs.readFileSync=(file,...args)=>file==='/proc/self/mountinfo' ? ${JSON.stringify(mount)} : read(file,...args);
      {${program}}
    `,
      ],
      { encoding: 'utf8', input: JSON.stringify(input('Bash')) },
    );
    assert.equal(result.status, 0, result.stderr);
    if (allowed) assert.equal(result.stdout, '');
    else assert.match(result.stdout, /"deny"/);
  }
});
