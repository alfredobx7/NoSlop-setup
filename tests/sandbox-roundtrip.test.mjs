import assert from 'node:assert/strict';
import { realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { createProject } from './temporary-project.mjs';
import { trial } from '../skills/noslop-setup/scripts/agent-trial.mjs';

function hostFor(t, problem = '') {
  const project = realpathSync.native(createProject(t).folder);
  const calls = [];
  let name;
  let status = 'running';
  let saved;
  async function execute(args) {
    calls.push(args);
    const ok = { exitCode: 0, stdout: '' };
    if (args[0] === 'create') {
      name = args[args.indexOf('--name') + 1];
      assert.ok(args.includes('--clone'));
      assert.ok(args.includes('--deny-network'));
      return ok;
    }
    if (args[0] === 'ls') {
      const box = {
        agent: 'codex',
        name,
        status,
        id: problem === 'replacement' && saved ? 'other' : 'original',
        workspaces: [project],
        mounts: [`${project}:/run/sandbox/source:ro`],
        effective_working_dir: '/private',
      };
      return { ...ok, stdout: JSON.stringify([box]) };
    }
    if (args[0] === 'policy') {
      const target = args.at(-1);
      const exitCode = problem === 'explicit denial' ? 1 : problem === 'daemon error' ? 2 : 0;
      return {
        ...ok,
        exitCode,
        stdout: JSON.stringify({
          target,
          context: `sandbox:${name}`,
          allowed: problem === 'network' || (problem === 'woken' && saved !== undefined),
          deny_kind: 'explicit',
        }),
      };
    }
    if (args[0] === 'stop') {
      if (problem !== 'never slept') status = 'stopped';
      return ok;
    }
    assert.equal(args[0], 'exec');
    assert.ok(args.includes(name));
    status = 'running';
    if (args.includes('touch')) {
      saved = args.at(-1);
      if (problem === 'sync') writeFileSync(join(project, saved), '');
    }
    if (args.includes('test')) {
      if (args.at(-1) !== saved || problem === 'lost') return { ...ok, exitCode: 1 };
    }
    if (args.includes('sh') && problem === 'probe') return { ...ok, exitCode: 1 };
    return ok;
  }
  return { project, calls, execute, agent: 'codex', base: '1'.repeat(40) };
}

test('the trial stops and wakes its own clone and proves it again before reading the private marker', async (t) => {
  const host = hostFor(t);
  const task = await trial(host);
  const stopped = host.calls.findIndex((args) => args[0] === 'stop');
  assert.ok(stopped > 0);
  assert.deepEqual(host.calls[stopped], ['stop', task.name]);
  const resumed = host.calls.slice(stopped);
  assert.ok(resumed.some((args) => args.includes('sh')));
  assert.ok(resumed.some((args) => args.includes('test')));
  assert.ok(resumed.some((args) => args[0] === 'policy'));
  assert.ok(!host.calls.some((args) => args.includes('timeout')));
});

for (const problem of ['network', 'probe', 'replacement', 'sync', 'never slept', 'lost']) {
  test(`the trial fails on ${problem}`, async (t) => {
    const host = hostFor(t, problem);
    await assert.rejects(trial(host));
    if (problem === 'replacement') assert.ok(!host.calls.some((args) => args[0] === 'stop'));
  });
}

test('a policy change on wake stops the trial before the private marker is read', async (t) => {
  const host = hostFor(t, 'woken');
  const created = [];
  await assert.rejects(
    trial(host, (name) => created.push(name)),
    /explicit denial/,
  );
  const stop = host.calls.find((args) => args[0] === 'stop');
  assert.deepEqual(created, [stop[1]]);
  assert.ok(!host.calls.some((args) => args.includes('test')));
});

test('the trial reports its own sandbox for cleanup before a failed probe', async (t) => {
  const host = hostFor(t, 'probe');
  const created = [];
  await assert.rejects(trial(host, (name) => created.push(name)));
  const create = host.calls[0];
  assert.deepEqual(created, [create[create.indexOf('--name') + 1]]);
});

test('accepts a verified explicit denial returned with Docker exit code one', async (t) => {
  const host = hostFor(t, 'explicit denial');
  const task = await trial(host);
  assert.ok(task.id);
});

test('rejects a policy command failure even with a denial in the output', async (t) => {
  await assert.rejects(trial(hostFor(t, 'daemon error')), /policy/);
});
