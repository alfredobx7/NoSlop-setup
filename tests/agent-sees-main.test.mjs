import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { prepareSource } from '../skills/noslop-setup/templates/shared/checks/agents/host-state.mjs';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { createProject } from './temporary-project.mjs';

function cloneOfAgent(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'agent-sees-main-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const project = createProject(t, files);
  project.commit('Base');
  const base = project.git('rev-parse', 'HEAD');
  const folder = join(root, 'clone');
  project.git('clone', '--quiet', prepareSource(root, project.folder, base), folder);
  return { repository: new Repository(folder), base };
}

const settingsWith = (settings) => ({ 'checks/settings.json': JSON.stringify(settings) });

for (const [name, files, branch] of [
  ['the branch in the settings', settingsWith({ base: 'origin/develop' }), 'origin/develop'],
  ['main when the settings name no branch', settingsWith({}), 'origin/main'],
  ['main when there are no settings', {}, 'origin/main'],
]) {
  test(`the agent can compare its work with ${name}`, (t) => {
    const { repository, base } = cloneOfAgent(t, files);
    assert.equal(repository.commitOf(repository.branchNamed(branch)), base);
  });
}

test('a project whose main branch has the name of the private branch works too', (t) => {
  const { repository, base } = cloneOfAgent(t, settingsWith({ base: 'origin/source' }));
  assert.equal(repository.commitOf(repository.branchNamed('origin/source')), base);
});
