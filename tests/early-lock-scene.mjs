import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { saveSetup } from '../skills/noslop-setup/scripts/flow/record.mjs';
import { stepsFor } from '../skills/noslop-setup/scripts/flow/steps.mjs';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { SESSION_VARIABLES } from '../skills/noslop-setup/templates/shared/checks/hooks/agent-session.mjs';
import { copyIn, startEarlierPlace } from './earlier-place.mjs';
import { setupIn } from './setup-in.mjs';
import { createProject } from './temporary-project.mjs';

export const SCRIPTS = fileURLToPath(new URL('../skills/noslop-setup/scripts', import.meta.url)).replaceAll('\\', '/');
export const FLOW = `node "${SCRIPTS}/flow.mjs"`;
export const CLAUDE = '.claude/settings.local.json';
export const CODEX = '.codex/hooks.json';
export const WORDS = ['--answer', 'My own words'];
export const RETELL = ['done', 'retell', '--text', 'A page for neighbours'];
export const OWN_HOOK = { hooks: [{ type: 'command', command: 'echo own' }] };

export function scene(t, place, files = {}) {
  const home = mkdtempSync(join(tmpdir(), 'noslop-home-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const project = createProject(t, files);
  project.commit('Initial commit');
  const outside = Object.entries(process.env).filter(([name]) => !SESSION_VARIABLES.includes(name));
  const env = { ...Object.fromEntries(outside), HOME: home, USERPROFILE: home };
  const flowIn = (cwd, ...args) => flowAs({}, cwd, ...args);
  const flowAs = (session, cwd, ...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [`${SCRIPTS}/flow.mjs`, ...args], {
      cwd,
      encoding: 'utf8',
      env: { ...env, ...session },
    });
    return { status, output: `${stdout}${stderr}` };
  };
  const flow = (...args) => flowIn(project.folder, ...args);
  const [use, isEarlier] = place.split(' ').toReversed();
  const started = isEarlier ? startEarlierPlace(flow, project.folder, use) : flow('where', '--use', place, ...WORDS);
  assert.equal(started.status, 0, started.output);
  const copy = started.copy ?? copyIn(started.output);
  const mayRun = (command, { file = CLAUDE, tool = 'Bash', cwd = project.folder, input = { command } } = {}) => {
    const guard = JSON.parse(project.read(file)).hooks.PreToolUse[0].hooks[0].command;
    const { status, stdout, stderr } = spawnSync(guard, {
      cwd: project.folder,
      shell: true,
      encoding: 'utf8',
      env: { ...env, CLAUDE_PROJECT_DIR: file === CLAUDE ? project.folder : '' },
      input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input, cwd }),
    });
    assert.equal(status, 0, stderr);
    return !stdout.includes('"deny"');
  };
  return { home, env, project, folder: project.folder, copy, started, flow, flowIn, flowAs, mayRun };
}

export const finished = (setup, more) => {
  const consent = {
    state: 'done',
    hooks: [],
    agents: ['claude'],
    sandbox: 'docker',
    agentMode: 'gatekeeper',
    ...more,
  };
  const placed = { ...setup, records: { consent } };
  return {
    ...placed,
    records: { ...Object.fromEntries(stepsFor(placed).map((name) => [name, { state: 'done' }])), consent },
  };
};
export const finish = (folder, more) => saveSetup(new Repository(folder), finished(setupIn(folder), more));

export const NO_AGENT = ['--hooks', 'none', '--agents', 'none', '--sandbox', 'none'];
export const ADD = [
  '--for',
  'web',
  '--tools',
  'gitleaks',
  '--tests',
  'touch /tmp/free-code',
  '--test-file',
  'node --test',
];

export function answerChoices({ flow, mayRun }) {
  mayRun(`${FLOW} try-lock`);
  assert.equal(flow(...RETELL).status, 0);
  for (const step of ['confirm', 'stack', 'choices']) assert.equal(flow('done', step, ...WORDS).status, 0);
}

export function addChecks({ folder, env }) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [`${SCRIPTS}/add-checks.mjs`, ...ADD], {
    cwd: folder,
    encoding: 'utf8',
    env,
  });
  return { status, output: stdout + stderr };
}

export const saveConsent = (folder, choice) => {
  const setup = setupIn(folder);
  const consent = { ...setup.records.consent, ...choice };
  saveSetup(new Repository(folder), { ...setup, records: { ...setup.records, consent } });
};
export function verifyAgents({ folder, home }, choice) {
  saveConsent(folder, choice);
  const id = randomUUID();
  const setup = setupIn(folder);
  const records = { ...setup.records, 'agent-sandbox': { state: 'done', id } };
  saveSetup(new Repository(folder), { ...setup, records });
  const { agentMode: mode, agents, sandbox } = choice;
  const receipt = { project: realpathSync.native(folder), agentTrial: 2, mode, agents, sandbox };
  mkdirSync(join(home, '.noslop/private-tasks'), { recursive: true });
  writeFileSync(join(home, `.noslop/private-tasks/verified-${id}.json`), JSON.stringify(receipt));
}
export const WITH_AGENT = { agents: ['claude'], agentMode: 'gatekeeper', sandbox: 'docker' };
