import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { test } from 'node:test';
import { createWithFiles, minimalSettings, openEnvironment, serve } from './environment-dashboard.mjs';
import { createProject } from './temporary-project.mjs';

const LINK = /<a class="environment" href="\/environment"/;
const GITLEAKS = readFileSync(new URL('../gitleaks.toml', import.meta.url), 'utf8');
const SECRET = ['ghp', '_', 'x7Kq2mVb9TzLw4RnJc8YfHs3DgPa6Ue1WoQi'].join('');

const statusFor = (port, host) =>
  new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port, path: '/environment', headers: { host } }, (response) => {
      response.resume();
      resolve(response.statusCode);
    })
      .on('error', reject)
      .end();
  });

test('the page works in a project with nothing at all', async (t) => {
  const { status, text, rows, find } = await openEnvironment(t, createProject(t));
  assert.equal(status, 200);
  assert.match(text, /<h1>Development environment<\/h1>/);
  assert.match(text, /<b>Everything that is chosen is in place<\/b>/);
  assert.deepEqual(
    rows.filter(({ state }) => state === 'failed'),
    [],
  );
  assert.equal(find('NoSlop hooks', 'No NoSlop hooks').state, 'skipped');
  assert.equal(find('Packages', 'No packages').state, 'skipped');
  assert.equal(find('Programs', 'Node.js').version, process.versions.node);
});

test('every page of the server links to the environment, and the saved pages do not', async (t) => {
  const project = createWithFiles(t, { 'gitleaks.toml': GITLEAKS, 'checks/settings.json': minimalSettings() });
  const { open } = await serve(t, project);
  assert.match((await open('/')).text, LINK);
  project.runCheck('check.mjs');
  const { text } = await open('/');
  assert.match(
    text,
    /<p class="brand"><b>[^<]+<\/b> <span>NoSlop checks<\/span><\/p><a class="environment" href="\/environment">/,
  );
  const runs = readdirSync(join(project.folder, '.checks/runs')).filter((name) => name.endsWith('.html'));
  assert.equal(runs.length, 1);
  assert.match((await open(`/runs/${runs[0]}`)).text, LINK);
  for (const file of ['.checks/latest.html', `.checks/runs/${runs[0]}`]) {
    assert.doesNotMatch(project.read(file), /Development environment/);
  }
  const environment = (await open('/environment')).text;
  assert.match(environment, /href="\/environment" aria-current="page"/);
  assert.match(environment, new RegExp(`href="/runs/${runs[0]}"`));
});

test('only this computer may read the page, and it is never kept', async (t) => {
  const { port, open } = await serve(t, createProject(t));
  assert.equal(await statusFor(port, 'evil.test'), 404);
  assert.equal(await statusFor(port, `localhost:${port}`), 200);
  assert.equal((await open('/environment?again')).headers.get('cache-control'), 'no-store');
});

test('a failure ends with a page that can be read, and the server goes on', async (t) => {
  const { dashboard, open } = await serve(t, createProject(t));
  const { readBranches } = dashboard;
  dashboard.readBranches = () => Promise.reject(new Error('<b>broken</b>'));
  const { status, text } = await open('/environment');
  assert.equal(status, 500);
  assert.match(text, /could not be read/);
  assert.match(text, /&lt;b&gt;broken/);
  dashboard.readBranches = readBranches;
  assert.equal((await open('/environment')).status, 200);
});

test('a file that cannot be read gives one row, and the rest still shows', async (t) => {
  const project = createWithFiles(t, { 'package.json': { dependencies: {} }, 'AGENTS.md': 'Be kind.\n' });
  rmSync(join(project.folder, 'package.json'));
  mkdirSync(join(project.folder, 'checks/settings.json'), { recursive: true });
  project.write('.mcp.json', '{ "mcpServers": ');
  const { find, text } = await openEnvironment(t, project);
  assert.equal(find('Settings of the checks', 'checks/settings.json').state, 'failed');
  const servers = find('MCP servers in the project', 'MCP servers in the project');
  assert.equal(servers.state, 'failed');
  assert.match(servers.summary, /not valid JSON/);
  assert.equal(find('Instructions for agents', 'AGENTS.md').state, 'passed');
  assert.match(text, /things need attention<\/b>/);
  assert.match(text, /<a href="#attention-1">/);
  assert.match(text, /<details class="row" data-state="failed" id="attention-1" open>/);
});

test('secrets in commands and settings are hidden, and text from the project is escaped', async (t) => {
  const hook = (command) => ({ hooks: [{ type: 'command', command }] });
  const project = createWithFiles(t, {
    'gitleaks.toml': GITLEAKS,
    'lefthook.yml': `token: ${SECRET}\npre-push:\n  parallel: true\n`,
    '.claude/settings.json': {
      env: { INNER: 'value-of-env' },
      hooks: {
        Stop: [
          hook(`curl -H "Authorization: Bearer ${SECRET}" https://example.com`),
          hook('<script>alert(1)</script>'),
        ],
      },
    },
  });
  const { text, inGroup } = await openEnvironment(t, project);
  assert.equal(text.includes(SECRET), false);
  assert.equal(text.includes('value-of-env'), false);
  assert.equal(text.includes('<script>alert'), false);
  assert.match(text, /hidden, this line has a secret/);
  assert.match(text, /parallel: true/);
  assert.equal(inGroup('Claude Code')[1].summary, '<script>alert(1)</script>');
  assert.doesNotMatch(text, /were not searched for secrets/);
});

test('the page says it when the texts could not be searched for secrets', async (t) => {
  const project = createWithFiles(t, {
    'AGENTS.md': 'Be kind.\n',
    'package.json': { dependencies: { inner: 'git+https://robot:hunter2@example.com/inner.git' } },
  });
  const { status, text, find } = await openEnvironment(t, project);
  assert.equal(status, 200);
  assert.match(find('package.json', 'inner').summary, /https:\/\/robot:\(hidden\)@example\.com/);
  assert.equal(text.includes('hunter2'), false);
  assert.match(text, /were not searched for secrets[^<]*gitleaks\.toml is missing/);
});
