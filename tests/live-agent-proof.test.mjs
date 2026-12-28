import assert from 'node:assert/strict';
import test from 'node:test';
import { binding } from '../skills/noslop-setup/scripts/flow/agent-mode.mjs';
import { proveNetwork } from '../skills/noslop-setup/templates/shared/checks/agents/network.mjs';
import * as protectedFlow from '../skills/noslop-setup/scripts/flow/protected.mjs';
import { createProject } from './temporary-project.mjs';

test('a shell-only receipt cannot certify a live agent trial', (t) => {
  const repository = createProject(t);
  const proof = binding(repository, { agentMode: 'sandbox', agents: ['codex'], sandbox: 'docker' });
  assert.equal(proof.agentTrial, 2);
});

test('both protected modes require explicit approval for model usage', async (t) => {
  const project = createProject(t);
  for (const agentMode of ['gatekeeper', 'sandbox']) {
    const consent = { agentMode, agents: ['codex'], sandbox: 'docker' };
    const repository = { ...project, commitOf: () => 'a'.repeat(40), tryGit: () => null };
    await assert.rejects(
      protectedFlow.proveAgentMode(repository, { records: { consent } }, true, false),
      /reviewer|--agent-test/,
    );
  }
});

test('Docker explicit denials must match the sandbox and target even with exit code one', async () => {
  const check = (code, context) => async (args) => ({
    exitCode: code,
    stdout: JSON.stringify({
      type: 'network',
      action: 'net:connect:tcp',
      target: args.at(-1),
      allowed: false,
      deny_kind: 'explicit',
      context,
    }),
  });
  await proveNetwork(check(1, 'sandbox:trial'), 'trial');
  await assert.rejects(proveNetwork(check(1, 'sandbox:other'), 'trial'));
  await assert.rejects(proveNetwork(check(2, 'sandbox:trial'), 'trial'));
});

test('a successful process without private code is not proof of a working agent', async (t) => {
  const project = createProject(t);
  const api = { runTask: async () => 'done' };
  const host = { project: project.folder, execute: async () => ({ exitCode: 0, stdout: '' }) };
  const task = { name: 'task', agent: 'codex', folder: '/work' };
  await assert.rejects(protectedFlow.proveWriter(api, host, task), /private code/);
});

test('the trial uses the verified launcher and requires the exact private file', async (t) => {
  const project = createProject(t);
  const task = { name: 'box', agent: 'claude', folder: '/private' };
  let expected;
  const host = {
    project: project.folder,
    execute: async (args) => {
      assert.equal(args[3], task.name);
      assert.ok(expected);
      return { exitCode: 0, stdout: expected };
    },
  };
  const api = {
    runTask: async (used, actual, work) => {
      assert.equal(used, host);
      assert.equal(actual, task);
      assert.equal(work.limit, '0.25');
      expected = work.task.match(/export const proof = '[a-f0-9-]+';/)[0];
    },
  };
  await protectedFlow.proveWriter(api, host, task);
});

test('the trial gets its programs and packages in the same way as a real task', async (t) => {
  const project = createProject(t);
  const given = [];
  const api = { runTask: async (_host, _task, _work, install) => given.push(...install) };
  const settings = JSON.stringify({ sandbox: { image: 'node:22-slim', install: 'npm ci' } });
  const host = { base: 'main', project: project.folder, execute: async () => ({ exitCode: 0, stdout: '' }) };
  const trial = protectedFlow.asRealTask(api, { folder: project.folder, tryGit: () => settings });
  await assert.rejects(protectedFlow.proveWriter(trial, host, { agent: 'claude', name: 'box', folder: '/work' }));
  assert.ok(given.includes('npm ci') && given.includes('node:22-slim'));
});

test('a reviewer must return the actual challenge in read-only mode', async () => {
  const reviewer = { name: 'review', agent: 'claude' };
  await assert.rejects(
    protectedFlow.proveReader(reviewer, async () => ({ exitCode: 0, stdout: 'anything' })),
    /reviewer/,
  );
  await protectedFlow.proveReader(reviewer, async (sandbox, work) => {
    assert.equal(sandbox, reviewer);
    assert.equal(work.canOnlyRead, true);
    assert.equal(work.limit, '0.25');
    return { exitCode: 0, stdout: work.task.split(' ').at(-1) };
  });
});

test('manual sign-in pauses only for an operator and does not accept a closed input', async () => {
  const { Readable, PassThrough } = await import('node:stream');
  const output = new PassThrough();
  await assert.rejects(protectedFlow.waitForLogin('box', Readable.from([]), output), /cancelled/);
  await assert.rejects(protectedFlow.waitForLogin('box', Readable.from(['no\n']), output), /cancelled/);
  await protectedFlow.waitForLogin('box', Readable.from(['ready\n']), output);
});

test('the trial asks the configured reviewer model', async () => {
  const reviewer = { name: 'review', agent: 'codex' };
  await protectedFlow.proveReader(
    reviewer,
    async (sandbox, work) => {
      assert.equal(sandbox, reviewer);
      assert.equal(work.model, 'reviewer-test');
      return { exitCode: 0, stdout: work.task.split(' ').at(-1) };
    },
    'reviewer-test',
  );
});

test('the writer cannot pad the trial file to hide extra content', async (t) => {
  const project = createProject(t);
  let prefix;
  const api = {
    runTask: async (host, task, work) => {
      assert.equal(host.project, project.folder);
      assert.equal(task.agent, 'codex');
      prefix = work.task.match(/export const proof = '[a-f0-9-]+';/)[0].padEnd(128);
    },
  };
  const host = { project: project.folder, execute: async () => ({ exitCode: 0, stdout: prefix }) };
  await assert.rejects(
    protectedFlow.proveWriter(api, host, { agent: 'codex', name: 'box', folder: '/work' }),
    /private code/,
  );
});
