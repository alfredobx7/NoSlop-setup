import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { chmodSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { createWithFiles, minimalSettings, openEnvironment } from './environment-dashboard.mjs';
import { createProject } from './temporary-project.mjs';
import { createProtectedProject } from './walk-the-flow.mjs';

const OURS = '#!/bin/sh\nexec node checks/hooks/git-hook.mjs pre-push "$@"\n';
const FLOW = new URL('../skills/noslop-setup/scripts/flow.mjs', import.meta.url).href;
const isWindows = process.platform === 'win32';
const command = (text, more = {}) => ({ hooks: [{ type: 'command', command: text, ...more }] });

test('hooks that are chosen and turned on are on, for git and for each agent', async (t) => {
  const project = createProtectedProject(t, { hooks: 'protect-main,check-push,no-bypass', agents: 'codex' });
  const { find, inGroup } = await openEnvironment(t, project);
  assert.equal(find('NoSlop hooks', 'protect-main').state, 'passed');
  assert.equal(find('NoSlop hooks', 'check-push').state, 'passed');
  const bypass = find('NoSlop hooks', 'no-bypass');
  assert.equal(bypass.state, 'passed');
  assert.match(
    bypass.summary,
    /Connected in Codex\. Not connected for Claude Code: \.claude\/settings\.json does not exist/,
  );
  const off = find('NoSlop hooks', 'tests-first');
  assert.equal(off.state, 'skipped');
  assert.match(off.body, /The risk without it/);
  assert.equal(find('Git hooks', 'pre-push').state, 'passed');
  assert.match(find('Git hooks', 'pre-push').summary, /From NoSlop/);
  assert.ok(inGroup('Codex').length > 0);
  assert.equal(inGroup('Claude Code').length, 0);
});

test('hooks that are chosen but not connected are problems, with the reason and the fix', async (t) => {
  const project = createProtectedProject(t, { hooks: 'protect-main,check-push,no-bypass', agents: 'codex' });
  project.removeHook('pre-push');
  const hooks = JSON.parse(project.read('.codex/hooks.json'));
  delete hooks.hooks.PreToolUse;
  project.write('.codex/hooks.json', JSON.stringify(hooks));
  const { find } = await openEnvironment(t, project);
  const push = find('NoSlop hooks', 'check-push');
  assert.equal(push.state, 'failed');
  assert.match(push.whole, /No hook of ours for pre-push in \.git\/hooks\. Run node checks\/hooks\/turn-on\.mjs/);
  const bypass = find('NoSlop hooks', 'no-bypass');
  assert.equal(bypass.state, 'failed');
  assert.match(bypass.whole, /Not connected for Codex: \.codex\/hooks\.json does not start it at PreToolUse/);
});

test('the command on the page connects a hook of an agent again', async (t) => {
  const project = createProtectedProject(t, { hooks: 'no-bypass', agents: 'codex' });
  project.write('.codex/hooks.json', '{}\n');
  const home = { '.agents/skills/noslop-setup/scripts/flow.mjs': `import ${JSON.stringify(FLOW)};\n` };
  const { find } = await openEnvironment(t, project, home);
  const [fix] = /node "[^"]+" hooks --on no-bypass --agents codex --answer "[^"]+"/.exec(
    find('NoSlop hooks', 'no-bypass').summary,
  );
  execSync(fix, { cwd: project.folder, stdio: 'pipe' });
  assert.equal((await openEnvironment(t, project)).find('NoSlop hooks', 'no-bypass').state, 'passed');
});

test('when the settings cannot be read, the page does not guess what is chosen', async (t) => {
  const { find } = await openEnvironment(t, createWithFiles(t, { 'checks/settings.json': '{ "tools": ' }));
  assert.equal(find('NoSlop hooks', 'checks/settings.json').state, 'failed');
  assert.equal(find('NoSlop hooks', 'protect-main').state, 'warned');
  assert.match(find('NoSlop hooks', 'protect-main').summary, /Not known/);
});

test('without a list of hooks in the settings, the page does not say that somebody chose them', async (t) => {
  const { hooks: _none, ...settings } = JSON.parse(minimalSettings());
  const { find } = await openEnvironment(t, createWithFiles(t, { 'checks/settings.json': settings }));
  const { state, summary } = find('NoSlop hooks', 'check-push');
  assert.equal(state, 'failed');
  assert.match(summary, /^In force, because checks\/settings\.json has no list of hooks, but not connected/);
});

test('every hook file that git runs is shown with its whole text, and samples are not', async (t) => {
  const project = createProject(t);
  project.write('.git/hooks/pre-commit', '#!/bin/sh\necho my own hook\n');
  project.write('.git/hooks/pre-rebase.sample', 'echo sample\n');
  chmodSync(join(project.folder, '.git/hooks/pre-commit'), 0o755);
  const { find, inGroup } = await openEnvironment(t, project);
  assert.deepEqual(
    inGroup('Git hooks').map(({ name }) => name),
    ['pre-commit'],
  );
  assert.equal(find('Git hooks', 'pre-commit').state, 'passed');
  assert.match(find('Git hooks', 'pre-commit').summary, /Not from NoSlop/);
  assert.match(find('Git hooks', 'pre-commit').body, /echo my own hook/);
});

test('a hook that may not be run as a program is a problem', { skip: isWindows }, async (t) => {
  const project = createProject(t);
  project.write('.git/hooks/pre-push', OURS);
  chmodSync(join(project.folder, '.git/hooks/pre-push'), 0o644);
  const { find } = await openEnvironment(t, project);
  assert.equal(find('Git hooks', 'pre-push').state, 'failed');
  assert.match(find('Git hooks', 'pre-push').summary, /chmod \+x/);
});

test('with Husky the real files are shown, and one that git does not start is a problem', async (t) => {
  const project = createWithFiles(t, { '.husky/pre-push': OURS, '.husky/pre-commit': 'npm test\n' });
  project.write('.husky/_/pre-push', '#!/bin/sh\n');
  chmodSync(join(project.folder, '.husky/_/pre-push'), 0o755);
  project.git('config', 'core.hooksPath', '.husky/_');
  const { find } = await openEnvironment(t, project);
  const push = find('Git hooks', 'pre-push');
  assert.equal(push.state, 'passed');
  assert.match(push.body, /\.husky\/pre-push/);
  assert.equal(find('Git hooks', 'pre-commit').state, 'failed');
  assert.match(find('Git hooks', 'pre-commit').summary, /\.husky\/_\/pre-commit is missing/);
});

test('hook files that git never reads are not shown as working', async (t) => {
  const project = createWithFiles(t, { '.githooks/pre-commit': 'echo never\n' });
  const { find } = await openEnvironment(t, project);
  assert.equal(find('Git hooks', 'pre-commit').state, 'failed');
  assert.match(find('Git hooks', 'pre-commit').summary, /Git does not run this file/);
});

test('the settings are read from the main folder when the dashboard runs in a worktree', async (t) => {
  const project = createWithFiles(t, { 'checks/settings.json': minimalSettings() });
  project.write('.claude/settings.local.json', JSON.stringify({ hooks: { Stop: [command('echo main folder')] } }));
  project.git('worktree', 'add', '--quiet', '-b', 'other', '.worktrees/other');
  const worktree = { ...project, folder: join(project.folder, '.worktrees/other') };
  const { inGroup, text } = await openEnvironment(t, worktree);
  assert.equal(inGroup('Claude Code')[0].summary, 'echo main folder');
  assert.match(text, /<dt>Branch<\/dt><dd>main<\/dd>/);
});
