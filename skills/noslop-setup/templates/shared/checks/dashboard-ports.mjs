import { createHash } from 'node:crypto';
import { once } from 'node:events';

const MOST_DASHBOARDS = 20;
const LONGEST_ANSWER = 3000;
const SHORT_ANSWER = 500;
export const HIGHEST_PORT = 65535;

export const SILENT = 'silent';
export const PROJECT_HEADER = 'x-noslop-project';
export const STOP_HEADER = 'x-noslop-stop';
export const STAY_HEADER = 'x-noslop-stay';
export const ONLY_THIS_COMPUTER = '127.0.0.1';

export const nameOf = (folder) => createHash('sha256').update(folder).digest('hex').slice(0, 16);

export function portsFor(chosen) {
  const text = chosen ?? process.env.NOSLOP_DASHBOARD_PORT ?? '4747';
  const first = Number(text);
  if (!/^\d+$/.test(text) || first < 1 || first > HIGHEST_PORT) {
    throw new Error('--port is a number from 1 to 65535.');
  }
  return Array.from({ length: chosen === undefined ? MOST_DASHBOARDS : 1 }, (_, index) => first + index).filter(
    (port) => port <= HIGHEST_PORT,
  );
}

export async function listens(server, port) {
  server.listen(port, ONLY_THIS_COMPUTER);
  try {
    await once(server, 'listening');
    return true;
  } catch (error) {
    if (['EADDRINUSE', 'EACCES'].includes(error.code)) {
      return false;
    }
    throw error;
  }
}

export const askShortly = (port) => ask(port, { signal: AbortSignal.timeout(SHORT_ANSWER) });

export async function portsOf(name, ports, lastPort) {
  const names = await Promise.all(ports.map((port) => ask(port)));
  const answering = ports.filter((_, index) => names[index] === name);
  return answering.length > 0
    ? answering
    : ports.filter((port, index) => names[index] === SILENT && port === lastPort());
}

export async function ask(port, options = {}) {
  try {
    const { headers } = await fetch(`http://${ONLY_THIS_COMPUTER}:${port}/project`, {
      signal: AbortSignal.timeout(LONGEST_ANSWER),
      ...options,
    });
    return headers.get(PROJECT_HEADER);
  } catch ({ name }) {
    return name === 'TimeoutError' ? SILENT : null;
  }
}
