import { Worker } from 'node:worker_threads';
import { HIGHEST_PORT } from './dashboard-ports.mjs';
import { SettingsError } from './settings.mjs';

const PORT = 4746;
const HAS_TURN = 'NOSLOP_HAS_TURN';
const KEEPER = new URL('turn-keeper.mjs', import.meta.url);

function chosenPort() {
  const port = Number(process.env.NOSLOP_CHECK_PORT || PORT);
  if (!Number.isInteger(port) || port < 1 || port > HIGHEST_PORT) {
    throw new SettingsError(`NOSLOP_CHECK_PORT is a whole number from 1 to ${HIGHEST_PORT}.`);
  }
  return port;
}

const waitForTurn = (keeper, tell) =>
  new Promise((resolve) => {
    keeper.on('message', (text) => (text === HAS_TURN ? resolve() : tell(text)));
    keeper.on('error', ({ message }) => {
      tell(`This check cannot see if others are running, so it starts now. ${message}`);
      resolve();
    });
  });

export async function inTurn(project, work, { port = chosenPort(), tell = console.error } = {}) {
  if (process.env[HAS_TURN]) {
    return work();
  }
  const keeper = new Worker(KEEPER, { execArgv: [], workerData: { project, port, hasTurn: HAS_TURN } });
  await waitForTurn(keeper, tell);
  process.env[HAS_TURN] = 'yes';
  try {
    return await work();
  } finally {
    delete process.env[HAS_TURN];
    await keeper.terminate();
  }
}
