import '../../templates/shared/checks/installed-programs.mjs';
import { spawnSync } from 'node:child_process';
import { cleanEnvironment } from '../../templates/shared/checks/process.mjs';

const MOST_OUTPUT = 256 * 1024 * 1024;
const LAST_LINES = 30;

export function runCommand(command, args, { folder, shell = false }) {
  const { status, stdout, stderr, error } = spawnSync(command, args, {
    cwd: folder,
    shell,
    encoding: 'utf8',
    env: cleanEnvironment(),
    maxBuffer: MOST_OUTPUT,
    windowsHide: true,
  });
  const output = [stdout, stderr, error?.message].filter(Boolean).join('\n').trim();
  return { isGreen: status === 0, exitCode: status, output };
}

export const lastLines = (output) => output.split('\n').slice(-LAST_LINES).join('\n');
