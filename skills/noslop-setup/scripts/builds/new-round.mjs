import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { callScript } from './call-script.mjs';

export async function giveNewRound({ folder }, name) {
  const script = join(folder, 'checks', 'gatekeeper', 'new-round.mjs');
  if (!existsSync(script)) {
    throw new Error(
      'The installed checks of this project are older and cannot give a new round. Nothing was started. Ask the user to update the checks, and then call build again with the same name and continue: true.',
    );
  }
  const { exitCode, output } = await callScript(script, [name], { folder });
  if (exitCode !== 0) throw new Error(`No new round was given, and the task is still stopped.\n${output}`);
}
