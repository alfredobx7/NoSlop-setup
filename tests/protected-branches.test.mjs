import assert from 'node:assert/strict';
import test from 'node:test';
import { Repository } from '../checks/git.mjs';
import { isProtected } from '../checks/hooks/protected-branches.mjs';
import { createProject } from './temporary-project.mjs';

test('the usual branches and the one in the settings are protected, whatever the letters', (t) => {
  const project = createProject(t);
  const tests = { all: 'node --test', file: ['node', '--test'] };
  project.write('checks/settings.json', JSON.stringify({ base: 'origin/Release', tools: ['biome'], tests }));
  const repository = new Repository(project.folder);
  for (const name of ['main', 'Main', 'MASTER', 'Release', 'release']) {
    assert.equal(isProtected(repository, name), true, name);
  }
  assert.equal(isProtected(repository, 'release-notes'), false);
});
