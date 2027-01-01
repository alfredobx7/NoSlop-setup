import assert from 'node:assert/strict';
import test from 'node:test';
import { startPrograms } from '../skills/noslop-setup/scripts/builds/programs.mjs';

function computer({ isOn = false, canStart = true, containers = '', hasSandboxes = true } = {}) {
  const calls = [];
  const state = { isOn };
  const answer = (isGood, stdout = '') => ({ exitCode: isGood ? 0 : 1, stdout, stderr: isGood ? '' : 'not running' });
  const run = async (program, args) => {
    const command = [program, ...args].join(' ');
    calls.push(command);
    if (command.endsWith(' info')) return answer(state.isOn);
    if (command.endsWith(' start')) state.isOn = canStart;
    if (command.endsWith(' stop')) state.isOn = false;
    return answer(command.endsWith(' start') ? canStart : true, command.endsWith(' ps --quiet') ? containers : '');
  };
  const listSandboxes = async () => answer(hasSandboxes);
  return { calls, state, start: (program) => startPrograms(program, { run, listSandboxes }) };
}

for (const [program, start, stop] of [
  ['docker', 'docker desktop start', 'docker desktop stop'],
  ['podman', 'podman machine start', 'podman machine stop'],
]) {
  test(`${program} is started before the work and stopped after it`, async () => {
    const { calls, state, start: startAll } = computer();
    const stopAll = await startAll(program);
    assert.ok(calls.includes(start));
    assert.equal(state.isOn, true);
    assert.equal(await stopAll(), undefined);
    assert.ok(calls.includes(stop));
  });

  test(`${program} that the user already started is left on`, async () => {
    const { calls, state, start: startAll } = computer({ isOn: true });
    await (await startAll(program))();
    assert.equal(state.isOn, true);
    assert.ok(!calls.includes(start) && !calls.includes(stop));
  });
}

test('a container that somebody else started keeps Docker on, and the user is told', async () => {
  const { state, start } = computer({ containers: '4f2a\n' });
  const note = await (await start('docker'))();
  assert.equal(state.isOn, true);
  assert.match(note, /docker desktop stop/);
});

test('a program that cannot start stops the work before an agent uses any of the plan', async () => {
  const { start } = computer({ canStart: false });
  await assert.rejects(start('docker'), /docker is not running[\s\S]*Start it/);
});

test('Docker Sandboxes that does not answer stops the work, and what was started is stopped again', async () => {
  const { state, start } = computer({ hasSandboxes: false });
  await assert.rejects(start('docker'), /sbx ls/);
  assert.equal(state.isOn, false);
});
