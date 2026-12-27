import { connectTask } from './flow/task-remote.mjs';
import { parseArgs } from 'node:util';
import { readOptions } from '../templates/shared/checks/agents/options.mjs';
import { withoutControlCharacters } from '../templates/shared/checks/agents/stop.mjs';
import { Repository } from '../templates/shared/checks/git.mjs';
import { hostRoot, requireVerifiedMode } from './flow/agent-mode.mjs';
import { runtime, trustedBase, restrictedHost, launchRegistered } from './flow/protected.mjs';
import { readSetup } from './flow/record.mjs';
import { nextStep } from './flow/steps.mjs';

function selected(repository, agent) {
  const setup = readSetup(repository);
  const consent = setup?.records.consent;
  if (!['sandbox', 'gatekeeper'].includes(consent?.agentMode)) {
    throw new Error('The protected launcher requires a sandbox choice during setup.');
  }
  requireVerifiedMode(consent, repository);
  if (nextStep(setup) || setup.records.report?.state !== 'done')
    throw new Error('Complete setup before starting work.');
  if (!consent.agents.includes(agent)) throw new Error('Choose an agent approved during setup.');
  return consent;
}

function readWork() {
  const { values } = parseArgs({
    options: {
      agent: { type: 'string' },
      resume: { type: 'string' },
      task: { type: 'string' },
      minutes: { type: 'string' },
      limit: { type: 'string' },
      model: { type: 'string' },
    },
  });
  const { agent, resume, ...options } = values;
  const args = Object.entries(options).map(([name, value]) => `--${name}=${value}`);
  return { agent, resume, args };
}

async function start() {
  const repository = new Repository(process.cwd());
  const { agent, resume, args } = readWork();
  const consent = selected(repository, agent);
  const { work } = readOptions(['--sandbox', resume ?? 'new', ...args]);
  const api = await runtime();
  const base = await trustedBase(repository, consent);
  const root = hostRoot();
  const previous = resume ? api.readTask(root, repository.folder, resume) : null;
  if (previous && previous.mode !== consent.agentMode) throw new Error('Execution mode changed. Start a new task.');
  const project = previous ? previous.task.project : api.prepareSource(root, repository.folder, base);
  const host = restrictedHost(api, { project, base, agent });
  const task = previous ? previous.task : await api.createTask(host);
  if (!previous) api.registerTask(root, repository.folder, task, consent.agentMode);
  console.log(`Private task: ${task.name}. Continue with --resume ${task.name}.`);
  const output = await launchRegistered(api, repository, host, task, work);
  connectTask(repository, task);
  console.log(withoutControlCharacters(output));
}

try {
  await start();
} catch (error) {
  console.error(withoutControlCharacters(error.message));
  process.exitCode = 1;
}
