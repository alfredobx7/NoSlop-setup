import { statSync } from 'node:fs';
import { join } from 'node:path';
import { withFolder } from '../code-copy.mjs';
import { run } from '../process.mjs';
import { inContainer } from './container.mjs';

const IS_CLOSED =
  'set -e; id -u; cat /proc/net/route; test "$(id -u)" = 1000; test "$(wc -l < /proc/net/route)" -le 1; test ! -e /var/run/docker.sock';

const stampOf = (path) => {
  const found = statSync(path, { throwIfNoEntry: false });
  return found ? `${found.size} ${found.mtimeMs}` : 'missing';
};

function onThisComputer({ mostSeconds }, { folder }) {
  return {
    run: (command) => run(command, [], { folder, shell: true, mostSeconds }),
    runProgram: ([program, ...args]) =>
      run(program === 'node' ? process.execPath : program, args, { folder, mostSeconds }),
    send: async () => {},
    stamps: async (files) => files.map((file) => stampOf(join(folder, file))),
    close: async () => {},
  };
}

export async function withCommands(settings, project, work) {
  const commands = settings.sandbox ? inContainer(settings, project) : onThisComputer(settings, project);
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
