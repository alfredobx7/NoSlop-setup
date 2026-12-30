import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { stepsFor } from '../skills/noslop-setup/scripts/flow/steps.mjs';
import { addChecks, answerUntil, createNewProject, flow } from './walk-the-flow.mjs';

const PERSONAL = '.git/noslop/settings.json';
const CLAUDE = '.claude/settings.local.json';
const CODEX = '.codex/hooks.json';
const GUARD = /Direct host tools are blocked by NoSlop/;

const consent = (project, ...more) =>
  flow(project, 'done', 'consent', '--answer', 'Only on this computer', '--choices', 'personal', ...more);

function personalProject(t, { hooks = 'all', agents = 'all', sandbox = 'none', more = [] } = {}) {
  const project = createNewProject(t);
  answerUntil(project, 'choices');
  const result = consent(project, '--hooks', hooks, '--agents', agents, '--sandbox', sandbox, ...more);
  assert.equal(result.status, 0, result.output);
  project.git('switch', '--quiet', '--create', 'setup');
  assert.equal(flow(project, 'done', 'branch').status, 0);
  return project;
}

const json = (project, file) => JSON.parse(project.read(file));
const recordAll = (project, names) => {
  const setup = json(project, '.git/noslop/setup.json');
  for (const name of names) setup.records[name] ??= { state: 'done', words: 'Done' };
  project.write('.git/noslop/setup.json', JSON.stringify(setup));
};

test('personal choices leave nothing personal in the files that git sends', (t) => {
  const project = personalProject(t, { sandbox: 'docker' });
  addChecks(project);
  const shared = json(project, 'checks/settings.json');
  assert.deepEqual([shared.hooks, shared.sandbox], [[], undefined]);
  assert.doesNotMatch(project.read('AGENTS.md'), /poteto-mode|Never name an AI tool/);
  const personal = json(project, PERSONAL);
  assert.ok(personal.hooks.includes('protect-main') && personal.hooks.includes('review'));
  assert.equal(personal.sandbox.program, 'docker');
  assert.equal(flow(project, 'done', 'checks').status, 0);
  for (const file of ['.claude/settings.json', CLAUDE, CODEX])
    assert.equal(existsSync(join(project.folder, file)), false);
});

test('the step for agent hooks writes personal files that git does not see', (t) => {
  const project = personalProject(t);
  addChecks(project);
  recordAll(project, ['checks', 'git-hooks']);
  const { status, output } = flow(project, 'done', 'agent-hooks');
  assert.equal(status, 0, output);
  for (const file of [CLAUDE, CODEX]) assert.match(project.read(file), /claude-hook\.mjs/);
  assert.doesNotMatch(project.git('status', '--porcelain', '--untracked-files=all'), /settings\.local|codex\/hooks/);
});

for (const file of [CLAUDE, CODEX]) {
  test(`a personal choice never changes ${file} when the project shares it`, (t) => {
    const project = personalProject(t);
    addChecks(project);
    project.write(file, '{}\n');
    project.git('add', '--force', file);
    recordAll(project, ['checks', 'git-hooks']);
    const { status, output } = flow(project, 'done', 'agent-hooks');
    assert.equal(status, 1);
    assert.match(output, /in git/);
    assert.equal(project.read(file), '{}\n');
  });
}

test('the settings that the project already has stay as they are', (t) => {
  const project = personalProject(t, { hooks: 'protect-main,review', agents: 'claude' });
  const text = `${JSON.stringify({ base: 'main', tools: ['gitleaks'], tests: { all: 'node --test', file: ['node', '--test'] }, hooks: ['protect-main'] }, null, 2)}\n`;
  project.write('checks/settings.json', text);
  addChecks(project);
  assert.deepEqual(json(project, 'checks/settings.json').hooks, ['protect-main']);
  assert.equal(flow(project, 'done', 'checks').status, 0);
  assert.equal(project.runScript('update-checks.mjs', '--keep').status, 0);
  assert.deepEqual(json(project, 'checks/settings.json').hooks, ['protect-main']);
});

test('hooks and sandbox are changed among the personal choices', (t) => {
  const project = personalProject(t);
  addChecks(project);
  const before = project.read('checks/settings.json');
  const off = flow(project, 'hooks', '--off', 'review', '--answer', 'Not that one');
  assert.equal(off.status, 0, off.output);
  const use = flow(project, 'sandbox', '--use', 'podman', '--answer', 'Use podman');
  assert.equal(use.status, 0, use.output);
  const personal = json(project, PERSONAL);
  assert.equal(personal.hooks.includes('review'), false);
  assert.equal(personal.sandbox.program, 'podman');
  assert.equal(project.read('checks/settings.json'), before);
  assert.equal(existsSync(join(project.folder, '.claude')), false);
});

test('a hook that the project demands is not turned off by a personal choice', (t) => {
  const project = personalProject(t);
  addChecks(project);
  project.write(
    'checks/settings.json',
    JSON.stringify({ ...json(project, 'checks/settings.json'), hooks: ['review'] }),
  );
  const { status, output } = flow(project, 'hooks', '--off', 'review', '--answer', 'Not that one');
  assert.equal(status, 1);
  assert.match(output, /project demands/);
});

test('a personal gatekeeper needs a reviewer, and names it only on this computer', (t) => {
  const project = createNewProject(t);
  answerUntil(project, 'choices');
  const options = ['--hooks', 'all', '--agents', 'all', '--sandbox', 'docker', '--agent-mode', 'gatekeeper'];
  const without = consent(project, ...options);
  assert.equal(without.status, 1);
  assert.match(without.output, /--reviewer/);
  assert.equal(existsSync(join(project.folder, PERSONAL)), false);
  assert.equal(consent(project, ...options, '--reviewer', 'my-reviewer').status, 0);
  assert.equal(json(project, PERSONAL).gatekeeper.reviewer.sandbox, 'my-reviewer');
});

test('the agent is not shut out of the computer before its own setup is finished', (t) => {
  const more = ['--agent-mode', 'sandbox'];
  const project = personalProject(t, { more });
  const steps = stepsFor(json(project, '.git/noslop/setup.json'));
  assert.deepEqual(steps.slice(-3), ['agent-sandbox', 'report', 'agent-hooks']);
  addChecks(project);
  assert.equal(existsSync(join(project.folder, CLAUDE)), false);
  recordAll(project, steps.slice(0, -1));
  flow(project, 'done', 'agent-hooks');
  for (const file of [CLAUDE, CODEX]) assert.match(project.read(file), GUARD);
});

test('an unknown word for the place of the choices is refused', (t) => {
  const project = createNewProject(t);
  answerUntil(project, 'choices');
  const options = ['--hooks', 'none', '--agents', 'none', '--sandbox', 'none', '--answer', 'Yes'];
  const { status, output } = flow(project, 'done', 'consent', ...options, '--choices', 'somewhere');
  assert.equal(status, 1);
  assert.match(output, /project or personal/);
});

for (const file of [CLAUDE, CODEX, '.mcp.json']) {
  test(`a push with the personal file ${file} is stopped`, (t) => {
    const project = personalProject(t, { hooks: 'protect-main', agents: 'none' });
    addChecks(project);
    project.runInProject('checks/hooks/turn-on.mjs');
    project.git('init', '--quiet', '--bare', '.git/remote.git');
    project.git('remote', 'add', 'origin', '.git/remote.git');
    project.commit('Add the checks');
    assert.equal(project.tryGit(['push', 'origin', 'setup']).status, 0);
    project.write(file, '{ "args": ["scripts/builds/server.mjs"] }\n');
    project.git('add', '--force', file);
    project.git('commit', '--quiet', '--message', 'Add a file');
    const { status, output } = project.tryGit(['push', 'origin', 'setup']);
    assert.notEqual(status, 0);
    assert.match(output, /only for this computer/);
  });
}

test('a wrong hook name and a wrong list are explained with the file on this computer', async (t) => {
  const { settingsFor } = await import('../checks/settings-for.mjs');
  const { Repository } = await import('../checks/git.mjs');
  const project = personalProject(t, { agents: 'none', hooks: 'none' });
  addChecks(project);
  const read = () => settingsFor(new Repository(project.folder), 'fast');
  project.write(PERSONAL, JSON.stringify({ hooks: ['reviw'] }));
  assert.throws(read, /noslop\/settings\.json/);
  assert.throws(read, /^(?![\s\S]*checks\/settings)/);
  project.write(PERSONAL, JSON.stringify({ hooks: null }));
  assert.throws(read, /"hooks" is a list/);
});

test('an update of an older personal gatekeeper connects the tool, and git sees none of it', (t) => {
  const more = ['--agent-mode', 'gatekeeper', '--reviewer', 'my-reviewer'];
  const project = personalProject(t, { sandbox: 'docker', more });
  addChecks(project);
  recordAll(project, ['checks', 'git-hooks', 'agent-hooks']);
  project.git('add', '--all');
  project.commit('Add the checks');
  const { output } = project.runScript('update-checks.mjs', '--keep');
  for (const file of ['.mcp.json', '.codex/config.toml'])
    assert.ok(existsSync(join(project.folder, file)), `${file}: ${output}`);
  assert.doesNotMatch(project.git('status', '--porcelain', '--untracked-files=all'), /mcp|codex|settings\.local/);
});
