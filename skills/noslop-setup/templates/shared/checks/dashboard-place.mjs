import { join } from 'node:path';
import { readJson, writeWhole } from './files.mjs';

function isRunning(id) {
  try {
    return process.kill(id, 0);
  } catch ({ code }) {
    return code === 'EPERM';
  }
}

export class DashboardPlace {
  constructor(folder) {
    this.file = join(folder, 'dashboard.json');
  }

  save(port) {
    writeWhole(this.file, `${JSON.stringify({ port, processId: process.pid })}\n`);
  }

  port() {
    try {
      const { port, processId } = readJson(this.file);
      return Number.isInteger(processId) && processId > 0 && isRunning(processId) ? port : null;
    } catch {
      return null;
    }
  }
}
