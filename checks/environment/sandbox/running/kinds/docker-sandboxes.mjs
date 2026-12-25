import { join } from 'node:path';
import { entriesOf, textOf } from '../shape.mjs';

const MOUNT_MODE = /:(ro|rw)$/;

const sandboxOf = (entry) => ({
  name: textOf(entry.name),
  isRunning: entry.status === 'running',
  agent: textOf(entry.agent),
  image: textOf(entry.image),
  folder: textOf(entry.workspaces?.[0]).replace(MOUNT_MODE, ''),
  memory: textOf(entry.memory),
  processors: textOf(entry.cpus),
  made: entry.created_at,
  used: entry.last_used_at,
});

export const dockerSandboxes = {
  title: 'Docker Sandboxes',
  kind: 'Docker Sandbox',
  command: 'sbx',
  args: ['ls', '--json'],
  placeInHome: join('AppData', 'Local', 'DockerSandboxes', 'bin', 'sbx.exe'),
  read: (answer) => entriesOf(JSON.parse(answer)).map(sandboxOf),
};
