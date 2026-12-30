import { connect, createServer } from 'node:net';
import { listens, nameOf, ONLY_THIS_COMPUTER } from '../../templates/shared/checks/dashboard-ports.mjs';

const FIRST_PORT = 20_000;
const PORTS = 10_000;
const HEXADECIMAL = 16;
const GREETING = 'noslop-build:';
const LONGEST_WAIT = 5000;
const MOST_CHARACTERS = 1000;

const greetingOf = ({ commonFolder }) => `${GREETING}${nameOf(commonFolder)}:`;

export const portOf = ({ commonFolder }) =>
  FIRST_PORT + (Number.parseInt(nameOf(commonFolder).slice(0, 8), HEXADECIMAL) % PORTS);

export async function claimTurn(repository, name) {
  const sockets = new Set();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => socket.destroy());
    socket.on('close', () => sockets.delete(socket));
    socket.resume();
    socket.end(`${greetingOf(repository)}${name}`);
  });
  if (!(await listens(server, portOf(repository)))) return null;
  return () =>
    new Promise((resolve) => {
      server.close(resolve);
      for (const socket of sockets) socket.destroy();
    });
}

async function askWho(port) {
  try {
    let greeting = '';
    const socket = connect({ port, host: ONLY_THIS_COMPUTER, signal: AbortSignal.timeout(LONGEST_WAIT) });
    for await (const part of socket.setEncoding('utf8')) {
      greeting += part;
      if (greeting.length > MOST_CHARACTERS) break;
    }
    return greeting;
  } catch (error) {
    return error.code === 'ECONNREFUSED' ? null : '';
  }
}

export async function whoseTurn(repository) {
  const port = portOf(repository);
  const greeting = (await askWho(port)) || (await askWho(port));
  if (greeting === null) return null;
  if (greeting === '')
    throw new Error(`Port ${port} is used, but nobody answers. Try once more, and then tell the user.`);
  const ours = greetingOf(repository);
  if (greeting.startsWith(ours)) return greeting.slice(ours.length);
  throw new Error(
    greeting.startsWith(GREETING)
      ? `A task in another project uses port ${port}, which this project needs too. Wait until it is finished.`
      : `Port ${port} is used by another program, so no task can start. Ask the user to close that program.`,
  );
}
