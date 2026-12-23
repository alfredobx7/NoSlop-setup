import { parseArgs } from 'node:util';
import { portsFor } from './dashboard-ports.mjs';
import { addressOf, Dashboard } from './dashboard-server.mjs';

const HELP = `Usage: node checks/dashboard.mjs [options]

Shows every check of this project in the browser.

  --port <number>     Use this port. The default is the first free one from 4747.
  --address           Only say where the dashboard of this project is.
  --stop              Stop the dashboard of this project.
  --project <folder>  The default is the current folder.
  --background        Used by the hook that starts the dashboard with every session.
  --help              Show this help.`;

process.env.NoDefaultCurrentDirectoryInExePath = '1';

const NOT_RUNNING = 'No dashboard is running for this project.';

function tellTheHook(message) {
  if (process.connected) {
    process.send(message);
    process.disconnect();
  }
}

async function main({ port, project, background, stop, address: wantsAddress }) {
  const ports = portsFor(port);
  const dashboard = new Dashboard(project, { isPermanent: background });
  if (stop) {
    return (await dashboard.stop(ports)) ? 'The dashboard is stopped.' : NOT_RUNNING;
  }
  if (wantsAddress) {
    const [found] = await dashboard.find(ports);
    return found ? `The dashboard is on ${addressOf(found)}.` : NOT_RUNNING;
  }
  if (background) {
    await dashboard.startSession(ports, tellTheHook);
    return '';
  }
  const { isStarted, address } = await dashboard.start(ports);
  return isStarted
    ? `The dashboard is on ${address}. Stop it with Ctrl+C.`
    : `The dashboard is already on ${address}. Stop it with node checks/dashboard.mjs --stop.`;
}

const { values } = parseArgs({
  options: {
    port: { type: 'string' },
    project: { type: 'string', default: process.cwd() },
    background: { type: 'boolean' },
    address: { type: 'boolean' },
    stop: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  },
});

try {
  console.log(values.help ? HELP : await main(values));
} catch (error) {
  process.exitCode = 1;
  if (values.background) {
    tellTheHook({ problem: error.message });
  } else {
    console.error(error.message);
  }
}
