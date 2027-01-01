import { randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { posix } from 'node:path';
import { answerOf, tellLastSteps } from './agent-steps.mjs';
import { installedSandbox as sbx } from './sandbox.mjs';
import { agentInTime, checkLimit, whyItFailed } from './start.mjs';
import { Stop, withoutControlCharacters } from './stop.mjs';

const SOURCE = '/run/sandbox/source';
const PROBE = [
  'set -eu',
  'test "$(pwd -P)" = "$1"',
  'test "$(git rev-parse --show-toplevel)" = "$1"',
  'test -d /run/sandbox/source',
  'findmnt -rn -o OPTIONS --mountpoint /run/sandbox/source | tr , "\\n" | grep -qx ro',
  'test ! -w /run/sandbox/source',
  'git merge-base --is-ancestor "$2" HEAD',
  'probe=$(mktemp .noslop-proof.XXXXXXXX)',
  'test ! -e "/run/sandbox/source/$probe"',
  'rm -- "$probe"',
].join('\n');

const MOST_SHOWN = 400;
const lastPart = (text) => withoutControlCharacters(text).trim().slice(-MOST_SHOWN);
const endOf = ({ stdout = '', stderr = '', startError, isTooSlow }) => {
  const reason = isTooSlow ? 'It took too long.' : (startError?.message ?? startError ?? '');
  return [lastPart(stdout), lastPart(stderr), reason].filter(Boolean).join('\n');
};

async function checked({ execute = sbx }, args, operation, mostSeconds = 60) {
  const result = await execute(args, { mostSeconds });
  if (result.exitCode !== 0 || result.startError || result.isTooSlow) {
    throw new Stop(`Could not ${operation}. No local fallback is allowed.\n${endOf(result)}`.trim());
  }
  return result.stdout;
}

function sourceMount(mount, project) {
  const suffix = `:${SOURCE}:ro`;
  return mount.endsWith(suffix) && realpathSync.native(mount.slice(0, -suffix.length)) === project;
}

async function inspect(host, name) {
  const list = JSON.parse(await checked(host, ['ls', '--json'], 'list sandboxes'));
  const matches = Array.isArray(list) ? list.filter((entry) => entry?.name === name) : [];
  if (matches.length !== 1) throw new Stop('Expected exactly one sandbox for the task.');
  const { id, agent, status, mounts, workspaces, effective_working_dir: folder } = matches[0];
  const project = realpathSync.native(host.project);
  if (!['running', 'stopped'].includes(status)) throw new Stop('Unknown sandbox status.');
  if (
    typeof id !== 'string' ||
    !id.trim() ||
    agent !== host.agent ||
    !Array.isArray(workspaces) ||
    workspaces.length !== 1 ||
    realpathSync.native(workspaces[0]) !== project ||
    !Array.isArray(mounts) ||
    !mounts.every((mount) => typeof mount === 'string' && mount.endsWith(':ro')) ||
    mounts.filter((mount) => mount.endsWith(`:${SOURCE}:ro`)).length !== 1 ||
    !mounts.some((mount) => sourceMount(mount, project)) ||
    typeof folder !== 'string' ||
    !posix.isAbsolute(folder) ||
    posix.normalize(folder) !== folder ||
    folder === SOURCE ||
    folder.startsWith(`${SOURCE}/`)
  )
    throw new Stop('The agent, private clone or read-only project mount could not be verified.');
  return { name, id, agent, folder, status };
}

export async function createTask(host) {
  const { agent, base, project } = host;
  if (realpathSync.native(project) !== project) throw new Stop('Expected an absolute project path.');
  if (!['codex', 'claude'].includes(agent) || !/^[a-f0-9]{40}$/.test(base))
    throw new Stop('Invalid agent or base commit.');
  const name = `noslop-${randomUUID()}`;
  await checked(host, ['create', '--clone', '--name', name, agent, project], 'create the task sandbox', 600);
  const { id, folder } = await inspect(host, name);
  return { name, id, agent, folder, base, project: realpathSync.native(project) };
}

async function verifyIdentity(host, task, requireRunning) {
  if (task.project !== realpathSync.native(host.project) || task.base !== host.base || task.agent !== host.agent) {
    throw new Stop('The task belongs to another project, revision or agent.');
  }
  if (!/^noslop-[0-9a-f-]{36}$/.test(task.name)) throw new Stop('Unexpected sandbox name.');
  const current = await inspect(host, task.name);
  if (current.id !== task.id || current.folder !== task.folder) throw new Stop('The sandbox has been replaced.');
  if (requireRunning && current.status !== 'running') throw new Stop('The task sandbox is no longer running.');
}

export async function verifyTask(host, task) {
  await verifyIdentity(host, task, false);
  const probe = ['exec', '-w', task.folder, task.name, 'sh', '-c', PROBE, 'sh', task.folder, task.base];
  await checked(host, probe, 'prove that the private clone is isolated', 120);
  await verifyIdentity(host, task, true);
}

export async function runTask(host, task, work, install = []) {
  const { agent, folder, name } = task;
  const { execute = sbx } = host;
  checkLimit(agent, work.limit);
  work.signal?.throwIfAborted();
  await verifyTask(host, task);
  if (install.length) {
    work.signal?.throwIfAborted();
    await checked(
      host,
      ['exec', '-w', folder, name, ...install],
      'install the programs and packages of the project',
      600,
    );
    await verifyTask(host, task);
  }
  work.signal?.throwIfAborted();
  const args = ['exec', '-i', '-w', folder, name, ...agentInTime(agent, { ...work, showsSteps: true })];
  const result = await execute(args, { input: work.task, mostSeconds: work.seconds + 60, signal: work.signal });
  const problem = whyItFailed(result);
  if (problem) throw new Stop([problem, ...tellLastSteps(agent, result)].join('\n'));
  await verifyIdentity(host, task, true);
  return answerOf(agent, result);
}
