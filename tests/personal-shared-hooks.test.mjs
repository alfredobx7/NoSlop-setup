import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { Repository } from '../checks/git.mjs';
import { verifiedBinding } from '../skills/noslop-setup/scripts/flow/agent-mode.mjs';
import { createProject } from './temporary-project.mjs';
import { addChecks, answerUntil, createNewProject, flow } from './walk-the-flow.mjs';

const CODEX = '.codex/hooks.json';
const CLAUDE = '.claude/settings.local.json';

function projectWithSharedCodexHooks(t, agents) {
  const project = createNewProject(t);
  answerUntil(project, 'consent', { hooks: 'review,dashboard', agents: 'codex' });
  project.git('switch', '--quiet', '--create', 'setup');
  assert.equal(flow(project, 'done', 'branch').status, 0);
  addChecks(project);
  project.commit('Share the hooks for Codex');
  assert.equal(flow(project, 'start', '--again').status, 0);
  answerUntil(project, 'choices');
  const chosen = ['--hooks', 'review,protect-main', '--agents', agents, '--sandbox', 'none'];
  const consent = flow(project, 'done', 'consent', ...chosen, '--choices', 'personal', '--answer', 'Yes');
  assert.equal(consent.status, 0, consent.output);
  return project;
}

function recordUntilHooks(project) {
  const setup = JSON.parse(project.read('.git/noslop/setup.json'));
  for (const name of ['branch', 'checks', 'git-hooks']) setup.records[name] ??= { state: 'done' };
  project.write('.git/noslop/setup.json', JSON.stringify(setup));
}

for (const agents of ['claude', 'codex', 'none']) {
  test(`an update never changes the shared hooks for Codex when a person chose ${agents}`, (t) => {
    const project = projectWithSharedCodexHooks(t, agents);
    const shared = project.read(CODEX);
    project.runScript('update-checks.mjs', '--keep');
    assert.equal(project.read(CODEX), shared);
    assert.equal(existsSync(join(project.folder, CLAUDE)), false);
  });
}

test('someone who only uses Claude Code finishes next to shared hooks for Codex', (t) => {
  const project = projectWithSharedCodexHooks(t, 'claude');
  const shared = project.read(CODEX);
  recordUntilHooks(project);
  const { status, output } = flow(project, 'done', 'agent-hooks');
  assert.equal(status, 0, output);
  assert.match(project.read(CLAUDE), /claude-hook\.mjs/);
  assert.equal(project.read(CODEX), shared);
});

test('a stopped push never advises to delete a file that the project shares', (t) => {
  const project = projectWithSharedCodexHooks(t, 'claude');
  project.runInProject('checks/hooks/turn-on.mjs');
  project.git('init', '--quiet', '--bare', '.git/remote.git');
  project.git('remote', 'add', 'origin', '.git/remote.git');
  project.git('push', '--quiet', '--no-verify', 'origin', 'setup');
  project.write(CODEX, '{}\n');
  project.git('add', CODEX);
  project.git('commit', '--quiet', '--no-verify', '--message', 'Change the hooks');
  const { status, output } = project.tryGit(['push', 'origin', 'setup']);
  assert.notEqual(status, 0);
  assert.match(output, /project already shares/);
  assert.doesNotMatch(output, /git rm/);
});

test('the model and the limit of a personal reviewer belong to the verification', (t) => {
  const project = createProject(t);
  project.commit('Start');
  const consent = { agentMode: 'gatekeeper', agents: ['claude'], sandbox: 'docker' };
  const bound = (more) => {
    const reviewer = { sandbox: 'my-reviewer', ...more };
    project.write('.git/noslop/settings.json', JSON.stringify({ gatekeeper: { reviewer } }));
    return verifiedBinding(new Repository(project.folder), consent, null);
  };
  const first = bound({});
  assert.notDeepEqual(bound({ limit: 5 }), first);
  assert.notDeepEqual(bound({ model: 'another' }), first);
});
