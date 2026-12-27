import { findSandbox } from '../../templates/shared/checks/agents/sandbox.mjs';
import { proveClosed } from '../../templates/shared/checks/agents/proof.mjs';
import { reviewerIn } from '../../templates/shared/checks/gatekeeper/reviewer-settings.mjs';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { binding, hostRoot } from './agent-mode.mjs';

export async function runtime() {
  const load = (file) => import(new URL(`../../templates/shared/checks/agents/${file}.mjs`, import.meta.url).href);
  const [state, task, sandbox, network] = await Promise.all(['host-state', 'task', 'sandbox', 'network'].map(load));
  return { ...state, ...task, ...network, execute: sandbox.installedSandbox };
}

export async function trustedBase(repository, consent) {
  if (consent.agentMode !== 'gatekeeper') return repository.commitOf('HEAD');
  const main = repository.commitOf('origin/main');
  const settings = main && repository.tryGit('show', `${main}:checks/settings.json`);
  const config = settings && JSON.parse(settings);
  if (!config?.gatekeeper?.reviewer?.sandbox || config.sandbox?.program !== consent.sandbox) {
    throw new Error('Gatekeeper needs a separate reviewer and matching test isolation on origin/main.');
  }
  try {
    if (process.env.NOSLOP_SBX || process.env.NOSLOP_GH) throw new Error('Remove tool overrides.');
    const reviewer = reviewerIn(config);
    const sandbox = await findSandbox(reviewer.sandbox);
    if (sandbox.agent === 'codex' && reviewer.limit !== undefined)
      throw new Error('Remove the reviewer limit for this agent.');
    if (await proveClosed(sandbox)) throw new Error('Reviewer isolation failed.');
  } catch (error) {
    throw new Error(`Cannot verify the reviewer. ${error.message}`);
  }
  return main;
}

export async function proveAgentMode(repository, setup, live) {
  if (!live) throw new Error('Agent isolation is not verified. Use done agent-sandbox --live.');
  const { consent } = setup.records;
  const base = await trustedBase(repository, consent);
  const { prepareSource, execute } = await runtime();
  const { trial } = await import(new URL('../agent-trial.mjs', import.meta.url).href);
  const root = hostRoot();
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const project = prepareSource(root, repository.folder, base);
  for (const agent of consent.agents) {
    const created = (name) => console.log(`Trial sandbox: ${name}. Source: ${project}`);
    const task = await trial({ execute, project, agent, base }, created);
    const stopped = await execute(['stop', task.name], { mostSeconds: 120 });
    if (stopped.exitCode !== 0) throw new Error('Could not stop the trial sandbox.');
  }
  const id = randomUUID();
  const receipt = JSON.stringify(binding(repository, consent));
  writeFileSync(join(root, `verified-${id}.json`), receipt, { flag: 'wx', mode: 0o600 });
  return { state: 'done', commit: base, id };
}

export function restrictedHost(api, options) {
  const check = async (args, limits) => {
    const result = await api.execute(args, limits);
    if (result.exitCode === 1 && !result.isTooSlow && !result.startError) {
      const decision = JSON.parse(result.stdout);
      if (decision.allowed === false && decision.deny_kind === 'explicit') return { ...result, exitCode: 0 };
    }
    return result;
  };
  const execute = async (args, limits) => {
    if (args[0] === 'create') {
      return api.execute(['create', '--deny-network', api.blockedHosts, ...args.slice(1)], limits);
    }
    if (args[0] === 'exec') {
      const name = args[args.indexOf('-w') + 2];
      await api.proveNetwork(check, name);
    }
    return api.execute(args, limits);
  };
  return { ...options, execute };
}

export function launchRegistered(api, repository, host, task, work) {
  const settings = repository.tryGit('show', `${host.base}:checks/settings.json`);
  const command = settings && JSON.parse(settings).sandbox?.install;
  const install = command ? ['sh', '-ec', command] : [];
  return api.runTask(host, task, work, install);
}
