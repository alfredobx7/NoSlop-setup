import { withCommands } from '../skills/noslop-setup/templates/shared/checks/sandbox/commands.mjs';

const settings = { sandbox: { program: 'docker', image: 'node:22-slim' }, mostSeconds: 120 };
await withCommands(settings, { folder: process.argv[2], files: [] }, async (commands) => {
  console.log((await commands.run('cat /etc/hostname')).stdout.trim());
  await commands.run('while true; do true; done');
});
