import { requireLauncher } from './registered.mjs';
import { readOptions } from './options.mjs';
import { proveClosed } from './proof.mjs';
import { findSandbox } from './sandbox.mjs';
import { startAgent } from './start.mjs';
import { Stop } from './stop.mjs';

try {
  const { sandbox: name, work } = readOptions(process.argv.slice(2));
  if (work) {
    requireLauncher(process.cwd());
    requireLauncher(import.meta.dirname);
  }
  const sandbox = await findSandbox(name);
  process.exitCode = work ? await startAgent(sandbox, work) : await proveClosed(sandbox);
} catch (error) {
  if (!(error instanceof Stop)) {
    throw error;
  }
  console.error(error.message);
  process.exitCode = 2;
}
