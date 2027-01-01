import assert from 'node:assert/strict';
import test from 'node:test';
import { realpathSync } from 'node:fs';
import { createProject } from './temporary-project.mjs';
import { createTask, runTask } from '../skills/noslop-setup/templates/shared/checks/agents/task.mjs';

const work = { task: 'Private task', seconds: 30 };
const base = '1'.repeat(40);
const ok = { exitCode: 0, stdout: '', stderr: '' };

function scene(t, change = undefined) {
  const project = realpathSync(createProject(t).folder);
  const calls = [];
  const box = {
    name: '',
    id: 'sandbox-id',
    agent: 'codex',
    mounts: [`${project}:/run/sandbox/source:ro`],
    workspaces: [project],
    effective_working_dir: '/private',
    status: 'running',
  };
  async function execute(args, options) {
    calls.push({ args, input: options.input });
    if (args[0] === 'create') box.name = args[args.indexOf('--name') + 1];
    const result = { ...ok };
    change?.({ box, args, result, calls });
    if (args[0] === 'ls') result.stdout = JSON.stringify([box]);
    return result;
  }
  return { project, calls, execute, agent: 'codex', base };
}

test('creates a unique private clone and proves it live before sending a task', async (t) => {
  const host = scene(t);
  const task = await createTask(host);
  const second = await createTask(scene(t));
  assert.notEqual(task.name, second.name);
  assert.deepEqual(host.calls[0].args, ['create', '--clone', '--name', task.name, 'codex', host.project]);
  assert.equal(
    host.calls.some((call) => call.input),
    false,
  );
  assert.equal(task.id, 'sandbox-id');
  assert.equal(task.base, base);
  for (let attempt = 0; attempt < 2; attempt++) {
    host.calls.length = 0;
    await runTask(host, task, work);
    const sent = host.calls.filter((call) => call.input);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].input, work.task);
    const proof = host.calls.findIndex(({ args }) => args.includes('sh'));
    assert.ok(proof > 0 && proof < host.calls.indexOf(sent[0]));
    assert.ok(host.calls[proof].args.includes(task.name));
    assert.ok(host.calls[proof].args.join(' ').includes('/run/sandbox/source'));
    assert.ok(sent[0].args.includes('codex'));
  }
});

test('a failed creation cannot attach to a preexisting sandbox', async (t) => {
  const host = scene(t, ({ result }) => {
    result.exitCode = 1;
  });
  await assert.rejects(createTask(host), /create/i);
  assert.equal(host.calls.length, 1);
});

for (const fault of ['agent', 'id', 'write', 'mount', 'project', 'folder', 'proof', 'stopped', 'replaced']) {
  test(`never sends the task after failed verification of ${fault}`, async (t) => {
    let running = false;
    const host = scene(t, ({ box, args, result, calls }) => {
      if (!running) return;
      if (fault === 'agent') box.agent = 'claude';
      if (fault === 'id') box.id = 'other';
      if (fault === 'write') box.mounts.push('/host:/tmp:rw');
      if (fault === 'mount') box.mounts = ['/other:/run/sandbox/source:ro'];
      if (fault === 'project') box.workspaces = ['/other'];
      if (fault === 'folder') box.effective_working_dir = '/run/sandbox/source';
      if (fault === 'proof' && args.includes('sh')) result.exitCode = 1;
      if (fault === 'stopped') box.status = 'stopped';
      if (fault === 'replaced' && calls.some((call) => call.args.includes('sh'))) box.id = 'new';
    });
    const task = await createTask(host);
    running = true;
    await assert.rejects(runTask(host, task, work));
    assert.equal(
      host.calls.some((call) => call.input),
      false,
    );
  });
}

test('a sandbox that disappears after launch cannot report completed work', async (t) => {
  const host = scene(t, ({ box, args }) => {
    if (args.includes('timeout')) box.status = 'stopped';
  });
  const task = await createTask(host);
  await assert.rejects(runTask(host, task, work), /running/);
});

test('a failed dependency installation never starts the coding agent', async (t) => {
  const host = scene(t, ({ args, result }) => {
    if (args.includes('pnpm')) result.exitCode = 1;
  });
  const task = await createTask(host);
  await assert.rejects(runTask(host, task, work, ['pnpm', 'install', '--frozen-lockfile']), /install/);
  assert.equal(
    host.calls.some((call) => call.input),
    false,
  );
});

test('the task is bound to the initial project and base', async (t) => {
  const host = scene(t);
  const task = await createTask(host);
  await assert.rejects(runTask({ ...host, base: '2'.repeat(40) }, task, work), /revision/);
  await assert.rejects(runTask({ ...host, project: scene(t).project }, task, work), /project/);
  assert.equal(
    host.calls.some((call) => call.input),
    false,
  );
});

test('rejects duplicate source mounts and unknown sandbox states', async (t) => {
  const mounts = scene(t, ({ box }) => {
    box.mounts.push(box.mounts[0]);
  });
  await assert.rejects(createTask(mounts), /mount/);
  const states = scene(t, ({ box }) => {
    box.status = 'unknown';
  });
  await assert.rejects(createTask(states), /status/);
});

test('an aborted task cannot start dependency installation', async (t) => {
  const host = scene(t);
  const task = await createTask(host);
  const aborted = { ...work, signal: AbortSignal.abort() };
  await assert.rejects(runTask(host, task, aborted, ['pnpm', 'install']));
  assert.equal(
    host.calls.some((call) => call.args.includes('pnpm')),
    false,
  );
});

test('an agent that runs out of time leaves its last steps in the reason', async (t) => {
  const step = { type: 'tool_use', name: 'Bash', input: { command: 'node --test' } };
  const host = scene(t, ({ box, args, result }) => {
    box.agent = 'claude';
    if (!args.includes('timeout')) return;
    result.stdout = JSON.stringify({ type: 'assistant', message: { content: [step] } });
    result.exitCode = 124;
  });
  host.agent = 'claude';
  const task = await createTask(host);
  await assert.rejects(runTask(host, task, { ...work, limit: '2' }), ({ message }) => {
    assert.match(message, /time limit/);
    assert.match(message, /^- Bash: node --test$/m);
    return true;
  });
  assert.ok(host.calls.some(({ args }) => args.includes('stream-json')));
});

test('the reason of the time limit also comes without any step', async (t) => {
  const host = scene(t, ({ args, result }) => {
    if (args.includes('timeout')) result.exitCode = 124;
  });
  const task = await createTask(host);
  await assert.rejects(runTask(host, task, work), ({ message }) => {
    assert.match(message, /time limit/);
    assert.doesNotMatch(message, /last steps/);
    return true;
  });
});
