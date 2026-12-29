import { withFolder } from '../code-copy.mjs';
import { onThisComputer } from './computer.mjs';
import { inContainer } from './container.mjs';

const IS_CLOSED =
  'set -e; id -u; cat /proc/net/route; test "$(id -u)" = 1000; test "$(wc -l < /proc/net/route)" -le 1; test ! -e /var/run/docker.sock';

export async function withCommands(settings, project, work) {
  const computer = onThisComputer(project, settings.mostSeconds);
  const chosen = settings.sandbox ? inContainer(settings, project) : computer;
  const { runTool } = settings.sandbox?.toolsOnComputer ? computer : chosen;
  const commands = { ...chosen, runTool };
  try {
    return await work(commands);
  } finally {
    await commands.close();
  }
}

export const problemWithIsolation = (settings, packagesFrom) =>
  withFolder((folder) =>
    withCommands(settings, { folder, files: [], packagesFrom }, async (commands) => {
      const { exitCode, stdout, stderr } = await commands.run(IS_CLOSED);
      return exitCode === 0 ? null : `The sandbox is not closed. It answered: ${stdout}${stderr}`;
    }),
  );
