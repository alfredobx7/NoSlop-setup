import { connect, createServer } from 'node:net';
import { parentPort, workerData } from 'node:worker_threads';
import { listens, ONLY_THIS_COMPUTER } from './dashboard-ports.mjs';

const LONGEST_GREETING = 10_000;
const MOST_TRIES = 20;
const LONGEST_NAME = 80;
const GREETING = 'noslop-check:';
const UNSAFE_IN_A_TERMINAL = /[^\p{L}\p{N} ._-]/gu;

const { project, port, hasTurn } = workerData;

const server = createServer((socket) => {
  socket.on('error', () => socket.destroy());
  socket.resume();
  socket.write(`${GREETING}${project}\n`);
});

async function askWhoRuns() {
  const socket = connect(port, ONLY_THIS_COMPUTER);
  socket.on('error', () => socket.destroy());
  const closed = new Promise((resolve) => socket.once('close', resolve));
  const text = await new Promise((resolve) => {
    socket.once('data', (data) => resolve(data.toString()));
    closed.then(() => resolve(null));
    AbortSignal.timeout(LONGEST_GREETING).addEventListener('abort', () => resolve(''));
  });
  if (text?.startsWith(GREETING)) {
    socket.resume();
    const running = text.slice(GREETING.length).trim().replace(UNSAFE_IN_A_TERMINAL, '').slice(0, LONGEST_NAME);
    return { running, closed };
  }
  socket.destroy();
  return { isGone: text === null };
}

async function waitForTurn() {
  let told = null;
  let triesLeft = MOST_TRIES;
  while (!(await listens(server, port))) {
    const { running, closed, isGone } = await askWhoRuns();
    if (closed) {
      if (running !== told) {
        parentPort.postMessage(
          `A full check of ${running} is running on this computer. This one starts when it is done.`,
        );
      }
      told = running;
      triesLeft = MOST_TRIES;
      await closed;
    } else if (isGone && triesLeft > 0) {
      triesLeft -= 1;
    } else {
      throw new Error(`Port ${port} is used by another program. To choose another port, set NOSLOP_CHECK_PORT.`);
    }
  }
}

await waitForTurn();
parentPort.postMessage(hasTurn);
