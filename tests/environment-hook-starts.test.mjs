import assert from 'node:assert/strict';
import { chmodSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { openEnvironment } from './environment-dashboard.mjs';
import { createProtectedProject } from './walk-the-flow.mjs';

const CHOICE = { hooks: 'check-commit,check-push', agents: 'codex' };
const THROUGH = /through another script/;
const NOT_SEEN = /has not seen the checks start through it yet/;

function createProject(t) {
  const project = createProtectedProject(t, CHOICE);
  project.write('my-hooks/start.sh', project.read('.git/hooks/pre-push'));
  return project;
}

function writeHook(project, path, line) {
  project.write(path, `#!/bin/sh\n${line}\n`);
  chmodSync(join(project.folder, path), 0o755);
}

const saveStart = (project) => project.runInProject('checks/hooks/git-hook.mjs', 'pre-push');

test('a start from the hooks folder that git used before proves nothing for another folder', async (t) => {
  const project = createProject(t);
  const wrapper = ': NoSlop\nexec sh my-hooks/start.sh "$@"';
  writeHook(project, '.git/hooks/pre-push', wrapper);
  writeHook(project, 'other-hooks/pre-push', wrapper);
  project.git('hook', 'run', 'pre-push');
  assert.match((await openEnvironment(t, project)).find('Git hooks', 'pre-push').summary, THROUGH);
  project.git('config', 'core.hooksPath', 'other-hooks');
  const { find } = await openEnvironment(t, project);
  assert.equal(find('Git hooks', 'pre-push').state, 'warned');
  assert.match(find('Git hooks', 'pre-push').summary, NOT_SEEN);
  assert.equal(find('NoSlop hooks', 'check-push').state, 'warned');
});

test('a hook without the NoSlop line that starts nothing is never connected', async (t) => {
  const project = createProject(t);
  writeHook(project, '.git/hooks/pre-push', 'exit 0');
  saveStart(project);
  const { find } = await openEnvironment(t, project);
  assert.equal(find('Git hooks', 'pre-push').summary, 'Not from NoSlop');
  assert.equal(find('NoSlop hooks', 'check-push').state, 'failed');
});

test('a command after if, or after !, starts something', async (t) => {
  const project = createProject(t);
  writeHook(project, '.git/hooks/pre-push', ': NoSlop\nif sh my-hooks/start.sh; then\n  :\nfi');
  writeHook(project, '.git/hooks/commit-msg', ': NoSlop\n! sh my-hooks/start.sh');
  writeHook(project, '.git/hooks/pre-commit', ': NoSlop\nif ! test -f my-hooks/start.sh; then\n  exit 1\nfi');
  const { find } = await openEnvironment(t, project);
  for (const event of ['pre-push', 'commit-msg']) {
    assert.match(find('Git hooks', event).summary, NOT_SEEN, event);
  }
  assert.equal(find('Git hooks', 'pre-commit').state, 'failed');
});
