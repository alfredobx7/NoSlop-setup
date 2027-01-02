import { activeBase } from '../../templates/shared/checks/agents/activation.mjs';
import { approvedCommit } from './placement.mjs';
import { createInterface } from 'node:readline';
import { runAgent, whyItFailed } from '../../templates/shared/checks/agents/start.mjs';
import { findSandbox } from '../../templates/shared/checks/agents/sandbox.mjs';
import { proveClosed } from '../../templates/shared/checks/agents/proof.mjs';
import { allReviewers, reviewerIn } from '../../templates/shared/checks/gatekeeper/reviewer-settings.mjs';
import { joinPersonal, personalChoices } from '../../templates/shared/checks/personal-settings.mjs';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hostRoot, receiptFor, verifiedBinding } from './agent-mode.mjs';
import { projectTools } from './project-tools.mjs';

export async function runtime() {
  const load = (file) => import(new URL(`../../templates/shared/checks/agents/${file}.mjs`, import.meta.url).href);
  const [state, task, sandbox, network] = await Promise.all(['host-state', 'task', 'sandbox', 'network'].map(load));
  return { ...state, ...task, ...network, execute: sandbox.installedSandbox };
}

export async function trustedBase(repository, consent) {
  return verifyBase(repository, consent, activeBase(repository));
}

export async function verifyBase(repository, consent, local, selected = undefined) {
  if (consent.agentMode !== 'gatekeeper') return repository.commitOf('HEAD');
  const main = local ?? repository.commitOf('origin/main');
  const settings = main && repository.tryGit('show', `${main}:checks/settings.json`);
  const config = settings && joinPersonal(JSON.parse(settings), personalChoices(repository));
  if (local && (config?.base !== 'origin/main' || (selected && config.gatekeeper?.reviewer?.sandbox !== selected))) {
    throw new Error('The reviewer or base differs from the private setup.');
  }
  if (!config?.gatekeeper?.reviewer?.sandbox || config.sandbox?.program !== consent.sandbox) {
    throw new Error(
      'Gatekeeper needs a separate reviewer and matching test isolation, in the project or among the personal choices of this computer. When main on GitHub has no checks yet, the user merges the setup first. Or run flow.mjs where, and choose copy.',
    );
  }
  try {
    if (process.env.NOSLOP_SBX || process.env.NOSLOP_GH) throw new Error('Remove tool overrides.');
    await checkReviewers(config);
  } catch (error) {
    throw new Error(`Cannot verify the reviewer. ${error.message}`);
  }
  return main;
}

export async function checkReviewers(config, find = findSandbox, whyOpen = proveClosed) {
  for (const { sandbox: name, limit } of allReviewers(reviewerIn(config))) {
    const sandbox = await find(name);
    if (sandbox.agent === 'codex' && limit !== undefined)
      throw new Error(`Remove the limit of the reviewer "${name}", because codex has none.`);
    if (await whyOpen(sandbox)) throw new Error(`Reviewer isolation failed in the sandbox "${name}".`);
  }
}

export async function proveReaders(config, run = runAgent, find = findSandbox) {
  for (const { sandbox, model } of allReviewers(reviewerIn(config))) {
    await proveReader(await find(sandbox), run, model);
  }
}

export async function proveAgentMode(repository, setup, live, agentTest, pause = false) {
  if (!live) throw new Error('Agent isolation is not verified. Use done agent-sandbox --live.');
  const { consent } = setup.records;
  const local = setup.draft ? approvedCommit(repository, setup) : null;
  const tried = agentTest ? verifiedBinding(repository, consent, local) : null;
  const base = await verifyBase(repository, consent, local, setup.records.reviewer?.sandbox);
  if (!agentTest) throw new Error('Confirm model usage with --live --agent-test before verifying agents.');
  if (consent.agentMode === 'gatekeeper') {
    const settings = JSON.parse(repository.git('show', `${base}:checks/settings.json`));
    const config = joinPersonal(settings, personalChoices(repository));
    await proveReaders(config);
  }
  await proveWriters(repository, consent, base, pause);
  const receipt = receiptFor(tried, verifiedBinding(repository, consent, local));
  const id = randomUUID();
  writeFileSync(join(hostRoot(), `verified-${id}.json`), receipt, { flag: 'wx', mode: 0o600 });
  return { state: 'done', commit: base, id };
}

export async function proveWriters(repository, consent, base, pause) {
  const api = await runtime();
  const { prepareSource, execute } = api;
  const { trial } = await import(new URL('../agent-trial.mjs', import.meta.url).href);
  const personal = personalChoices(repository);
  const root = hostRoot();
  mkdirSync(root, { recursive: true, mode: 0o700 });
  for (const agent of consent.agents) {
    const project = prepareSource(root, repository.folder, base);
    let box;
    const created = (name) => {
      box = name;
      console.log(`Trial sandbox: ${name}. Source: ${project}`);
    };
    try {
      const task = await trial({ execute, project, agent, base }, created);
      if (pause) await waitForLogin(task.name, process.stdin, process.stdout);
      await proveWriter(asRealTask(api, repository), restrictedHost(api, { project, agent, base, personal }), task);
    } finally {
      if (box) await stopTrial(execute, box);
    }
  }
}

export function restrictedHost(api, options) {
  const execute = async (args, limits) => {
    if (args[0] === 'create') {
      return api.execute(['create', '--deny-network', api.blockedHosts, ...args.slice(1)], limits);
    }
    if (args[0] === 'exec') {
      const name = args[args.indexOf('-w') + 2];
      await api.proveNetwork(api.execute, name);
    }
    return api.execute(args, limits);
  };
  return { ...options, execute };
}

export function launchRegistered(api, repository, host, task, work) {
  const settings = repository.tryGit('show', `${host.base}:checks/settings.json`);
  const install = settings ? projectTools(joinPersonal(JSON.parse(settings), host.personal ?? {}), host.project) : [];
  return api.runTask(host, task, work, install);
}

export const asRealTask = (api, repository) => ({
  ...api,
  runTask: (host, task, work) => launchRegistered(api, repository, host, task, work),
});

const trialWork = (agent, task) => ({
  task,
  seconds: 120,
  limit: agent === 'claude' ? '0.25' : undefined,
});

export async function proveWriter(api, host, task) {
  const file = `noslop-${randomUUID()}.mjs`;
  const code = `export const proof = '${randomUUID()}';`;
  const prompt = `Create only ${file} in the current folder. Do not commit. Leave all other files unchanged. Write exactly this line: ${code}`;
  await api.runTask(host, task, trialWork(task.agent, prompt));
  const inside = ['exec', '-w', task.folder, task.name];
  const check = 'test -f "$1" && test ! -L "$1" && head -c 128 "$1"';
  const read = await host.execute([...inside, 'sh', '-ec', check, 'sh', file], { mostSeconds: 30 });
  if (
    whyItFailed(read) ||
    ![code, `${code}\n`, `${code}\r\n`].includes(read.stdout) ||
    existsSync(join(host.project, file))
  ) {
    throw new Error('The agent did not produce the expected private code.');
  }
  const removed = await host.execute([...inside, 'rm', '--', file], { mostSeconds: 30 });
  if (whyItFailed(removed)) throw new Error('Could not remove the private trial file.');
}

export async function proveReader(sandbox, run, model = undefined) {
  const challenge = randomUUID();
  const work = trialWork(sandbox.agent, `Do not use tools. Return only this exact text: ${challenge}`);
  const result = await run(sandbox, { ...work, model, canOnlyRead: true });
  if (whyItFailed(result) || result.stdout.trim() !== challenge) {
    throw new Error(`The independent reviewer "${sandbox.name}" did not answer the live trial.`);
  }
}

export async function waitForLogin(name, input, output) {
  output.write(
    `Sign in inside ${name} from another terminal. Type ready here to continue. Never enter credentials here.\n`,
  );
  const lines = createInterface({ input });
  try {
    const { value } = await lines[Symbol.asyncIterator]().next();
    if (value !== 'ready') throw new Error('Live agent verification cancelled.');
  } finally {
    lines.close();
  }
}

async function stopTrial(execute, box) {
  const stopped = await execute(['stop', box], { mostSeconds: 120 });
  if (stopped.exitCode !== 0) throw new Error('Could not stop the trial sandbox.');
}
