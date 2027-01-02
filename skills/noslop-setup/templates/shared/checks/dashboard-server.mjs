import { once } from 'node:events';
import { createServer, request } from 'node:http';
import {
  ask,
  askShortly,
  listens,
  nameOf,
  ONLY_THIS_COMPUTER,
  portsOf,
  PROJECT_HEADER,
  SILENT,
  STAY_HEADER,
  STOP_HEADER,
} from './dashboard-ports.mjs';
import { DashboardPlace } from './dashboard-place.mjs';
import { environmentPage } from './environment/page/environment-page.mjs';
import { Repository } from './git.mjs';
import { localBranches } from './log-page/branch-list.mjs';
import { ENVIRONMENT, TASKS } from './log-page/navigation/navigation.mjs';
import { openPage } from './log-page/open-page.mjs';
import { renderEmptyPage, renderPage } from './log-page/page.mjs';
import { Log } from './log.mjs';
import { settingsFor } from './settings-for.mjs';
import { readTasks } from './task-page/read-tasks.mjs';
import { renderTasks } from './task-page/render-tasks.mjs';

const NOTHING = 'There is no such check. Run node checks/check.mjs first.';
const UNTIL_STOPPED = '/until-stopped';
const ALWAYS = 'always';
const THIS_SESSION = 'this session';

async function isNotNeeded(port, stays) {
  try {
    await once(
      request({
        host: ONLY_THIS_COMPUTER,
        port,
        path: UNTIL_STOPPED,
        agent: false,
        headers: { [STAY_HEADER]: stays },
      }).end(),
      'response',
    );
    return true;
  } catch {
    return false;
  }
}

export const addressOf = (port) => `http://localhost:${port}`;

export class Dashboard {
  constructor(folder, { isPermanent = false } = {}) {
    this.stays = isPermanent ? ALWAYS : THIS_SESSION;
    this.repository = new Repository(folder);
    this.log = new Log(this.repository.mainFolder);
    this.project = this.log.project;
    this.place = new DashboardPlace(this.log.folder);
    this.name = nameOf(this.repository.mainFolder);
    this.waiting = new Map();
    this.reading = null;
    this.server = createServer((question, response) => this.answer(question, response));
  }

  findBase() {
    try {
      return this.repository.findBase(settingsFor(this.repository, 'fast').base, 'HEAD', { includeUncommitted: true })
        .base;
    } catch {
      return null;
    }
  }

  mayOpenPage() {
    try {
      return settingsFor(this.repository, 'fast').openLog;
    } catch {
      return false;
    }
  }

  readLocal() {
    return this.log.tryTo(() => localBranches(this.repository, this.findBase()), null);
  }

  readBranches() {
    return { runs: this.log.tryTo(() => this.log.readRuns().reverse(), []), local: this.readLocal() };
  }

  readEnvironment() {
    this.reading ??= environmentPage(this.repository, async () => this.readBranches()).finally(() => {
      this.reading = null;
    });
    return this.reading;
  }

  pageFor(path) {
    if (path === TASKS) return renderTasks(this.project, readTasks(this.repository), this.readBranches());
    const runs = this.log.readRuns().reverse();
    const id = /^\/runs\/([\w-]+)\.html$/.exec(path)?.[1];
    const isStart = ['/', '/latest.html'].includes(path);
    if (isStart && runs.length === 0) {
      return renderEmptyPage(this.project);
    }
    const run = id ? runs.find((candidate) => candidate.id === id) : isStart && runs[0];
    return run
      ? renderPage(run, { project: this.project, runs, local: this.readLocal(), isLatest: !id, isServed: true })
      : null;
  }

  letWait(stays, response) {
    if (stays === ALWAYS && [this.stays, ...this.waiting.values()].includes(ALWAYS)) {
      response.writeHead(200, { connection: 'close' }).end();
      return;
    }
    this.waiting.set(response, stays);
    response.on('close', () => this.waiting.delete(response));
  }

  send(response, page, status = page ? 200 : 404) {
    response.writeHead(status, {
      'content-type': `text/${page ? 'html' : 'plain'}; charset=utf-8`,
      'cache-control': 'no-store',
      connection: 'close',
      [PROJECT_HEADER]: this.name,
    });
    response.end(page ?? NOTHING);
  }

  answer({ headers, method, url }, response) {
    const { port } = this.server.address();
    const isFromHere = [`localhost:${port}`, `${ONLY_THIS_COMPUTER}:${port}`].includes(headers.host);
    if (isFromHere && url === UNTIL_STOPPED && headers[STAY_HEADER]) {
      this.letWait(headers[STAY_HEADER], response);
      return;
    }
    if (isFromHere && method === 'GET' && url.split('?')[0] === ENVIRONMENT) {
      this.readEnvironment().then(({ page, status }) => this.send(response, page, status));
      return;
    }
    const page =
      isFromHere && method === 'GET' && url !== '/project'
        ? this.log.tryTo(() => this.pageFor(new URL(url, 'http://localhost').pathname))
        : null;
    this.send(response, page);
    if (isFromHere && method === 'POST' && headers[STOP_HEADER] === this.name) {
      this.close();
    }
  }

  close() {
    this.server.close();
    for (const response of this.waiting.keys()) {
      response.writeHead(200, { connection: 'close' }).end();
    }
  }

  async isOurs(port) {
    const answer = await askShortly(port);
    return answer === this.name || (answer === SILENT && this.place.port() === port);
  }

  async start(ports) {
    const [known] = await this.find(ports);
    if (known) {
      return { isStarted: false, port: known, address: addressOf(known) };
    }
    for (const port of ports) {
      const isStarted = await listens(this.server, port);
      if (isStarted) {
        this.log.tryToWrite(() => this.place.save(port));
      }
      if (isStarted || (await this.isOurs(port))) {
        return { isStarted, port, address: addressOf(port) };
      }
    }
    throw new Error(
      `Port ${ports.join(', ')} is already used by another program. Choose another: node checks/dashboard.mjs --port 4800`,
    );
  }

  async stay(ports, welcome = () => {}) {
    const found = await this.start(ports);
    welcome(found);
    return found.isStarted || (await isNotNeeded(found.port, this.stays)) || this.stay(ports);
  }

  startSession(ports, tell = () => {}) {
    return this.stay(ports, ({ isStarted, address }) => {
      if (isStarted && this.mayOpenPage()) {
        openPage(address);
      }
      tell({ address });
    });
  }

  find(ports) {
    return portsOf(this.name, ports, () => this.place.port());
  }

  async stop(ports) {
    const found = await this.find(ports);
    await Promise.all(found.map((port) => ask(port, { method: 'POST', headers: { [STOP_HEADER]: this.name } })));
    return found.length > 0;
  }
}
