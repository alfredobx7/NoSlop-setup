import '../../templates/shared/checks/installed-programs.mjs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { LINES_OF_TWO_REPORTS } from '../../templates/shared/checks/gatekeeper/stop.mjs';
import { cleanEnvironment } from '../../templates/shared/checks/process.mjs';

export function callScript(file, args, { folder, onLine = (_line) => {} }) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [file, ...args], {
      cwd: folder,
      env: cleanEnvironment(),
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const lines = [];
    const keep = (line) => {
      lines.push(line);
      onLine(line);
    };
    createInterface({ input: child.stdout }).on('line', keep);
    createInterface({ input: child.stderr }).on('line', keep);
    child.on('error', (error) => resolve({ exitCode: null, output: error.message }));
    child.on('close', (exitCode) => resolve({ exitCode, output: lines.slice(-LINES_OF_TWO_REPORTS).join('\n') }));
  });
}
