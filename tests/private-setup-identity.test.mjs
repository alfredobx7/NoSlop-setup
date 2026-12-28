import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { createProject } from './temporary-project.mjs';

const FLOW = fileURLToPath(new URL('../skills/noslop-setup/scripts/flow.mjs', import.meta.url));

function draftOf(t, project) {
  const home = mkdtempSync(join(tmpdir(), 'noslop-home-'));
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }));
  const { status, stdout, stderr } = spawnSync(process.execPath, [FLOW, 'draft'], {
    cwd: project.folder,
    encoding: 'utf8',
    env: { ...process.env, HOME: home, USERPROFILE: home },
  });
  return { status, text: stdout + stderr };
}

test('a private setup commits with the name and address that the project uses', (t) => {
  const project = createProject(t);
  project.commit('First');
  project.git('config', '--local', 'user.name', 'Only Here');
  project.git('config', '--local', 'user.email', 'only-here@example.com');
  const { status, text } = draftOf(t, project);
  assert.equal(status, 0, text);
  const draft = new Repository(/^Private setup: (.+)$/m.exec(text)[1]);
  assert.equal(draft.git('config', '--local', 'user.name'), 'Only Here');
  assert.equal(draft.git('config', '--local', 'user.email'), 'only-here@example.com');
});

test('a project whose main branch has another name is told the reason', (t) => {
  const project = createProject(t);
  project.commit('First');
  project.git('branch', '-m', 'main', 'master');
  const { status, text } = draftOf(t, project);
  assert.equal(status, 1);
  assert.match(text, /no branch named main/);
  assert.match(text, /flow\.mjs start/);
});
