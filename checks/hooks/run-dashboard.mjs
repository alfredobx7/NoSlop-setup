import { tmpdir } from 'node:os';
import { portsFor } from '../dashboard-ports.mjs';
import { Dashboard } from '../dashboard-server.mjs';

if (!process.env.CI) {
  const dashboard = new Dashboard(import.meta.dirname);
  process.chdir(tmpdir());
  await dashboard.startSession(portsFor());
}
