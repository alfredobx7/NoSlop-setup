import '../installed-programs.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asTheUserHadIt } from '../installed-programs.mjs';
import { Repository } from '../git.mjs';

const DASHBOARD = fileURLToPath(new URL('../dashboard.mjs', import.meta.url));

async function startInBackground() {
  const { mainFolder } = new Repository(dirname(DASHBOARD));
  const dashboard = spawn(process.execPath, [DASHBOARD, '--background', '--project', mainFolder], {
    cwd: tmpdir(),
    env: asTheUserHadIt(process.env),
    detached: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    windowsHide: true,
  });
  const [answer] = await Promise.race([once(dashboard, 'message'), once(dashboard, 'exit')]);
  dashboard.unref();
  return answer?.address
    ? `The dashboard for the checks of this project is on ${answer.address}.`
    : `The dashboard could not start: ${answer?.problem ?? 'it stopped at once'}`;
}

if (!process.env.CI) {
  const additionalContext = await startInBackground().catch(
    ({ message }) => `The dashboard could not start: ${message}`,
  );
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext } }));
}
