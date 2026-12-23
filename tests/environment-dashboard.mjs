import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { Dashboard } from '../skills/noslop-setup/templates/shared/checks/dashboard-server.mjs';
import { createProject } from './temporary-project.mjs';

const GROUP = /<div class="group"><b>/;
const ROW =
  /<details class="row" data-state="(\w+)"[^>]*>\s*<summary>.*?<span class="name">(.*?)<\/span><span class="side">(.*?)<\/span><span class="took">(.*?)<\/span><\/summary>\s*<div class="body">(.*?)<\/div><\/details>/gs;
const ENTITIES = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&amp;': '&' };
const OTHER_HOMES = ['CLAUDE_CONFIG_DIR', 'CODEX_HOME'];

const plain = (text) => text.replace(/<[^>]+>/g, '\n').replace(/&(lt|gt|quot|#39|amp);/g, (sign) => ENTITIES[sign]);

const rowsIn = (page) =>
  page.split(GROUP).flatMap((part) => {
    const group = plain(part.slice(0, part.indexOf('</b>')));
    return [...part.matchAll(ROW)].map(([, state, name, summary, version, body]) => ({
      group,
      state,
      name: plain(name),
      summary: plain(summary),
      version: plain(version),
      body: plain(body),
      whole: plain(`${summary}\n${body}`),
    }));
  });

export const minimalSettings = (more = {}) =>
  JSON.stringify({ tools: ['gitleaks'], tests: { all: 'node --test', file: ['node', '--test'] }, hooks: [], ...more });

export function useVariables(t, variables) {
  const before = Object.fromEntries(Object.keys(variables).map((name) => [name, process.env[name]]));
  const set = ([name, value]) =>
    value === undefined ? delete process.env[name] : Object.assign(process.env, { [name]: value });
  Object.entries(variables).forEach(set);
  t.after(() => Object.entries(before).forEach(set));
}

export const putFirstInPath = (t, folder) => useVariables(t, { PATH: `${folder}${delimiter}${process.env.PATH}` });

function createHome(t, files) {
  const home = mkdtempSync(join(tmpdir(), 'noslop-home-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  useVariables(t, {
    HOME: home,
    USERPROFILE: home,
    ...Object.fromEntries(OTHER_HOMES.map((name) => [name, undefined])),
  });
  for (const [file, value] of Object.entries(files)) {
    mkdirSync(dirname(join(home, file)), { recursive: true });
    writeFileSync(join(home, file), typeof value === 'string' ? value : JSON.stringify(value));
  }
  return home;
}

export async function serve(t, project) {
  const dashboard = new Dashboard(project.folder);
  await new Promise((resolve) => dashboard.server.listen(0, '127.0.0.1', resolve));
  t.after(() => dashboard.close());
  const { port } = dashboard.server.address();
  const open = async (path) => {
    const response = await fetch(`http://localhost:${port}${path}`);
    return { status: response.status, headers: response.headers, text: await response.text() };
  };
  return { dashboard, port, open };
}

export async function openEnvironment(t, project, home = {}) {
  createHome(t, typeof home === 'function' ? home(project) : home);
  const { open } = await serve(t, project);
  const { status, text } = await open('/environment');
  const rows = rowsIn(text);
  const inGroup = (group) => rows.filter((row) => row.group === group);
  const find = (group, name) => inGroup(group).find((row) => row.name === name);
  return { status, text, rows, inGroup, find };
}

export function createWithFiles(t, files = {}) {
  const texts = Object.entries(files).map(([file, value]) => [
    file,
    typeof value === 'string' ? value : JSON.stringify(value),
  ]);
  const project = createProject(t, Object.fromEntries(texts));
  project.commit('Initial commit');
  return project;
}
