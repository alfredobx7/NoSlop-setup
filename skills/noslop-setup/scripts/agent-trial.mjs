import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createTask, verifyTask } from '../templates/shared/checks/agents/task.mjs';
import { Stop } from '../templates/shared/checks/agents/stop.mjs';

const DENIED = 'github.com,**.github.com,**.githubusercontent.com';

function withRestrictions(host, onCreated) {
  const execute = async (args, options) => {
    const command = args[0] === 'create' ? ['create', '--deny-network', DENIED, ...args.slice(1)] : args;
    const result = await host.execute(command, options);
    if (args[0] === 'create' && result.exitCode === 0) onCreated?.(args[args.indexOf('--name') + 1]);
    return result;
  };
  return { ...host, execute };
}

async function required(host, args, expected = [0]) {
  const result = await host.execute(args, { mostSeconds: 120 });
  if (!expected.includes(result.exitCode) || result.startError || result.isTooSlow) {
    throw new Stop(`The sandbox trial failed at ${args[0]}.`);
  }
  return result.stdout;
}

async function checkNetwork(host, name) {
  for (const target of ['github.com:443', 'github.com:22', 'api.github.com:443', 'ssh.github.com:443']) {
    const output = await required(host, ['policy', 'check', 'network', '--json', '--sandbox', name, target], [0, 1]);
    const reply = JSON.parse(output);
    if (
      reply.target !== target ||
      reply.context !== `sandbox:${name}` ||
      reply.allowed !== false ||
      reply.deny_kind !== 'explicit'
    )
      throw new Stop(`Missing explicit denial for ${target}.`);
  }
}

async function requireStopped(host, task) {
  const list = JSON.parse(await required(host, ['ls', '--json']));
  const matches = list.filter((entry) => entry.name === task.name);
  if (matches.length !== 1 || matches[0].id !== task.id || matches[0].status !== 'stopped') {
    throw new Stop('Could not confirm a stopped sandbox.');
  }
}

export async function trial(host, onCreated = undefined) {
  const task = await createTask(withRestrictions(host, onCreated));
  const { name, folder } = task;
  const marker = `noslop-proof-${randomUUID()}`;
  const inside = ['exec', '-w', folder, name];
  const checkHost = () => {
    if (existsSync(join(host.project, marker))) throw new Stop('A sandbox file appeared in the source.');
  };
  await verifyTask(host, task);
  await checkNetwork(host, name);
  await required(host, [...inside, 'touch', marker]);
  checkHost();
  await verifyTask(host, task);
  await required(host, ['stop', name]);
  await requireStopped(host, task);
  await verifyTask(host, task);
  await checkNetwork(host, name);
  await required(host, [...inside, 'test', '-f', marker]);
  checkHost();
  await required(host, [...inside, 'rm', '--', marker]);
  return task;
}
