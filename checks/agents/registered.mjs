import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { Repository } from '../git.mjs';
import { personalChoices } from '../personal-settings.mjs';
import { activeBase } from './activation.mjs';
import { provenCommit } from './rules-of-copy.mjs';
import { Stop } from './stop.mjs';

export function reviewerOnThisComputer(repository) {
  const reviewer = personalChoices(repository).gatekeeper?.reviewer;
  return reviewer ? { reviewer } : {};
}

function readSetup(repository) {
  const file = join(repository.commonFolder, 'noslop', 'setup.json');
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}

export function protectedRecords(repository) {
  const setup = readSetup(repository);
  if (!setup) return null;
  const { records } = setup;
  const mode = records.consent?.agentMode;
  if (mode === undefined || mode === 'local') return null;
  if (!['gatekeeper', 'sandbox'].includes(mode)) throw new Stop('Invalid agent mode.');
  return records;
}

export const isAgentLocked = (repository) =>
  protectedRecords(repository)?.['agent-hooks']?.state === 'done' || readSetup(repository)?.locked === true;

export function requireLauncher(folder) {
  let parent = folder;
  while (!existsSync(join(parent, '.git'))) {
    if (dirname(parent) === parent) return;
    parent = dirname(parent);
  }
  try {
    if (!protectedRecords(new Repository(folder))) return;
  } catch {
    throw new Stop('Cannot verify project settings. Check the project before using work.mjs.');
  }
  throw new Stop('Use the verified work.mjs launcher for this project.');
}

export async function verifyRegistered(repository, name) {
  const local = activeBase(repository, true);
  const records = protectedRecords(repository);
  if (records?.consent.agentMode !== 'gatekeeper') return false;
  const root = join(homedir(), '.noslop', 'private-tasks');
  const proof = records['agent-sandbox'];
  const { agents, sandbox } = records.consent;
  const expected = {
    project: realpathSync.native(repository.folder),
    mode: 'gatekeeper',
    agents,
    sandbox,
    agentTrial: 2,
    ...reviewerOnThisComputer(repository),
    ...(local ? { commit: provenCommit(readSetup(repository), local) } : {}),
  };
  if (proof?.state !== 'done' || !/^[0-9a-f-]{36}$/.test(proof.id) || process.env.NOSLOP_SBX || process.env.NOSLOP_GH)
    throw new Stop('Missing protected setup.');
  const receipt = JSON.parse(readFileSync(join(root, `verified-${proof.id}.json`), 'utf8'));
  if (!isDeepStrictEqual(receipt, expected))
    throw new Stop(
      'The agents, the sandbox or the reviewer are not the ones that the setup proved. A person changes them back, or runs the step agent-sandbox of the setup again.',
    );
  const load = (file) => import(new URL(`./${file}.mjs`, import.meta.url).href);
  const { readTask } = await load('host-state');
  const { task, mode } = readTask(root, repository.folder, name);
  if (mode !== 'gatekeeper' || !agents.includes(task.agent)) throw new Stop('Invalid private task.');
  const { proveNetwork } = await load('network');
  const { installedSandbox } = await load('sandbox');
  await proveNetwork(installedSandbox, name);
  const { verifyTask } = await load('task');
  if (repository.tryGit('merge-base', '--is-ancestor', task.base, local ?? 'origin/main') === null)
    throw new Stop('The task started from a commit that is not part of the main branch.');
  await verifyTask({ agent: task.agent, project: task.project, base: task.base }, task);
  for (const repo of [repository, new Repository(task.project)]) {
    if (repo.git('remote', 'get-url', '--all', `sandbox-${name}`) !== `/sandbox/${name}`)
      throw new Stop('Invalid task transport.');
  }
  if (repository.tryGit('config', '--get-all', `remote.sandbox-${name}.uploadpack`) !== uploadCommand(name))
    throw new Stop('Invalid task transport.');
  return true;
}

export function uploadCommand(name) {
  if (!/^noslop-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(name)) throw new Stop('Invalid transport name.');
  return `sbx upload-pack '${name}'`;
}
