import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { dockerSandboxes } from '../environment/sandbox/running/kinds/docker-sandboxes.mjs';
import { run } from '../process.mjs';
import { Stop, withoutControlCharacters } from './stop.mjs';

const MOST_SECONDS_TO_LIST = 60;
const KNOWN_AGENTS = ['claude', 'codex'];
const INSTALLED = join(homedir(), dockerSandboxes.placeInHome);
const INSTALL_PAGE = 'https://docs.docker.com/ai/sandboxes/';

export async function sbx(args, { mostSeconds, input = null, signal = null }) {
  const installed = existsSync(INSTALLED) ? INSTALLED : dockerSandboxes.command;
  const [program, ...first] = process.env.NOSLOP_SBX ? JSON.parse(process.env.NOSLOP_SBX) : [installed];
  return run(program, [...first, ...args], { folder: homedir(), mostSeconds, input, signal });
}

async function listSandboxes(signal) {
  const limits = { mostSeconds: MOST_SECONDS_TO_LIST, signal };
  const { exitCode, startError, stdout, stderr } = await sbx(['ls', '--json'], limits);
  if (startError) {
    throw new Stop(`The program sbx cannot be started. Install Docker Sandboxes: ${INSTALL_PAGE}`);
  }
  if (exitCode !== 0) {
    const reason = withoutControlCharacters(stderr).trim();
    throw new Stop(`\`sbx ls\` failed. Run it yourself, and \`sbx login\` if it asks for that. ${reason}`);
  }
  try {
    return JSON.parse(stdout);
  } catch {
    return null;
  }
}

function realPath(folder) {
  try {
    const path = realpathSync.native(folder);
    return process.platform === 'win32' ? path.toLowerCase() : path;
  } catch {
    return null;
  }
}

function checkPlace({ name, mounts, workspaces }) {
  const project = realPath(process.cwd());
  if (!project || !workspaces?.some((folder) => realPath(folder) === project)) {
    throw new Stop(`The sandbox ${name} is not for this project. Run this in the project's main folder.`);
  }
  if (!mounts?.length || !mounts.every((mount) => mount.endsWith(':ro'))) {
    throw new Stop(
      `The sandbox ${name} may be able to change the project. Make a new one with \`sbx create --clone\`.`,
    );
  }
}

const isTextList = (value) => Array.isArray(value) && value.every((item) => typeof item === 'string');

function isUnderstood({ mounts, workspaces, effective_working_dir: folder }) {
  return isTextList(mounts ?? []) && isTextList(workspaces ?? []) && typeof folder === 'string' && folder !== '';
}

export async function findSandbox(name, signal = null) {
  const sandboxes = await listSandboxes(signal);
  if (!Array.isArray(sandboxes)) {
    throw new Stop('The answer of `sbx ls --json` is not understood. Update sbx and try again.');
  }
  const found = sandboxes.find((sandbox) => sandbox?.name === name);
  if (!found) {
    throw new Stop(`There is no sandbox with the name ${name}. \`sbx ls\` shows the names.`);
  }
  if (!KNOWN_AGENTS.includes(found.agent)) {
    throw new Stop(`The sandbox ${name} has another agent. Make one for claude or codex.`);
  }
  if (!isUnderstood(found)) {
    throw new Stop(`What sbx says about the sandbox ${name} is not understood. Update sbx and try again.`);
  }
  checkPlace(found);
  return { name, agent: found.agent, folder: found.effective_working_dir };
}

export function installedSandbox(args, { mostSeconds, input = null, signal = null }) {
  const program = existsSync(INSTALLED) ? INSTALLED : dockerSandboxes.command;
  return run(program, args, { folder: homedir(), mostSeconds, input, signal });
}
