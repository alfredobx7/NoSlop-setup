import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { activeBase } from '../../templates/shared/checks/agents/activation.mjs';
import { callScript } from './call-script.mjs';
import { allBuilds } from './records.mjs';
import { claimTurn, whoseTurn } from './turn.mjs';

const NOT_READY = 1;
const RESULTS = [
  { part: 'merged', said: /^MERGED/ },
  { part: 'closed', said: /^CLOSED/ },
  { part: 'ready', said: /^READY/ },
];

function partOf({ exitCode, output }) {
  if (exitCode === 0) return RESULTS.find(({ said }) => said.test(output))?.part ?? 'unknown';
  return exitCode === NOT_READY ? 'notReady' : 'unknown';
}

export async function recheckAll(repository, { openPrograms }) {
  if (activeBase(repository) !== null) {
    throw new Error(
      'A local setup does not check open pull requests again. Merge them one at a time. The next new task starts from the newest main, and every test runs there.',
    );
  }
  const script = join(repository.folder, 'checks', 'gatekeeper', 'recheck.mjs');
  if (!existsSync(script)) {
    throw new Error(
      'The installed checks of this project are older and cannot check again. Ask the user to update them.',
    );
  }
  const release = await claimTurn(repository, 'recheck');
  if (!release) {
    throw new Error(
      `${(await whoseTurn(repository)) ?? 'Another task'} is running now, so nothing was checked again. Try when it is finished.`,
    );
  }
  try {
    const results = new Map();
    const finished = allBuilds(repository).filter(({ state }) => state === 'done');
    if (finished.length === 0) return { results };
    const stopPrograms = await openPrograms();
    let note;
    try {
      for (const { name } of finished) {
        const answer = await callScript(script, [name], { folder: repository.folder });
        results.set(name, { part: partOf(answer), output: answer.output });
      }
    } finally {
      note = await stopPrograms();
    }
    return { results, note };
  } finally {
    await release();
  }
}
