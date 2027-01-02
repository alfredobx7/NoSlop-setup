import '../../templates/shared/checks/installed-programs.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { warn } from '../../templates/shared/checks/gatekeeper/stop.mjs';
import { cleanEnvironment } from '../../templates/shared/checks/process.mjs';

const RUN_BUILD = fileURLToPath(new URL('./run-build.mjs', import.meta.url));

const start = ({ folder }, name) =>
  spawn(process.execPath, [RUN_BUILD, name], {
    cwd: folder,
    env: cleanEnvironment(),
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
  });

export function startInBackground(repository, name) {
  const child = start(repository, name);
  child.on('error', ({ message }) => warn(`The task ${name} could not be started: ${message}`));
  child.unref();
}

export async function runInBackground(repository, name) {
  await once(start(repository, name), 'close');
}
