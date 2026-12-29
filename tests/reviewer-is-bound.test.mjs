import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Repository } from '../checks/git.mjs';
import { problemWithMode, verifiedBinding } from '../skills/noslop-setup/scripts/flow/agent-mode.mjs';
import { useVariables } from './environment-dashboard.mjs';
import { createProject } from './temporary-project.mjs';

const ID = '11111111-2222-3333-4444-555555555555';

test('another reviewer on this computer needs a new verification', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'noslop-home-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  useVariables(t, { HOME: home, USERPROFILE: home });
  const project = createProject(t);
  project.commit('Start');
  const choose = (sandbox) =>
    project.write('.git/noslop/settings.json', JSON.stringify({ gatekeeper: { reviewer: { sandbox } } }));
  const consent = { agentMode: 'gatekeeper', agents: ['codex'], sandbox: 'docker' };
  const setup = { records: { consent, 'agent-sandbox': { state: 'done', id: ID } } };
  const repository = new Repository(project.folder);
  choose('first-reviewer');
  const root = join(home, '.noslop', 'private-tasks');
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, `verified-${ID}.json`), JSON.stringify(verifiedBinding(repository, consent, null)));
  assert.equal(problemWithMode(repository, setup), null);
  choose('another-reviewer');
  assert.match(problemWithMode(repository, setup), /not verified/);
});
