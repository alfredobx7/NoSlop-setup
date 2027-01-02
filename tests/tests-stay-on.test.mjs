import assert from 'node:assert/strict';
import test from 'node:test';
import { Repository } from '../checks/git.mjs';
import { keepTestsOn } from '../skills/noslop-setup/scripts/builds/tests-on.mjs';
import { claimTurn } from '../skills/noslop-setup/scripts/builds/turn.mjs';
import { createProject } from './temporary-project.mjs';

function scene(t) {
  const repository = new Repository(createProject(t).folder);
  const events = [];
  const start = async (program) => {
    events.push(`start ${program}`);
    return async () => events.push(`stop ${program}`);
  };
  return { repository, events, ...keepTestsOn(repository, start) };
}

test('what the terminal started is stopped when the chat closes', async (t) => {
  const { events, openTests, closeTests } = scene(t);
  await openTests('docker');
  await closeTests();
  assert.deepEqual(events, ['start docker', 'stop docker']);
});

test('nothing is stopped while a task is being built', async (t) => {
  const { repository, events, openTests, closeTests } = scene(t);
  await openTests('docker');
  t.after(await claimTurn(repository, 'other'));
  await closeTests();
  assert.deepEqual(events, ['start docker']);
});
