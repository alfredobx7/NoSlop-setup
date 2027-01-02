import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { activeBase } from '../skills/noslop-setup/templates/shared/checks/agents/activation.mjs';
import { namesThisComputer } from '../skills/noslop-setup/templates/shared/checks/hooks/personal-files.mjs';
import { CLAUDE, CODEX, FLOW, WORDS } from './early-lock-scene.mjs';
import { localPlace, ready } from './local-place-scene.mjs';
import { setupIn } from './setup-in.mjs';

const MCP = '.mcp.json';

async function toolsFrom({ command, args }, { folder, env }) {
  const child = spawn(command, args, { cwd: folder, env, stdio: ['pipe', 'pipe', 'inherit'] });
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })}\n`);
  const [line] = await once(createInterface({ input: child.stdout }), 'line');
  child.stdin.end();
  await once(child, 'exit');
  return JSON.parse(line).result.tools.map(({ name }) => name);
}

for (const use of ['personal', 'both']) {
  test(`with ${use} the project uses the locked rules, and git sees nothing of them`, async (t) => {
    const box = await ready(t, use);
    const { project, folder, copy, report, mayRun, env } = box;
    assert.match(report.output, /environment is ready/);
    assert.match(report.output, /start a new one/);
    assert.equal(activeBase(copy), copy.commitOf('HEAD'));
    assert.equal(project.git('status', '--porcelain', '--untracked-files=all'), '');
    assert.equal(project.git('branch', '--format=%(refname:short)'), 'main');
    for (const file of ['checks', 'AGENTS.md', '.git/noslop/setup.json', '.git/noslop/lock.json', CODEX])
      assert.equal(existsSync(join(folder, file)), false, file);
    assert.equal(namesThisComputer(project.read(MCP)), true);
    assert.match(project.read(CLAUDE), /Direct host tools are blocked/);
    assert.doesNotMatch(project.read(CLAUDE), /being set up/);
    assert.equal(mayRun('npm install left-pad'), false);
    assert.equal(mayRun(`${FLOW} start --again`), false);
    assert.equal(mayRun('', { tool: 'Write', input: { file_path: 'start.js', content: '1' } }), false);
    const server = JSON.parse(project.read(MCP)).mcpServers.noslop;
    assert.ok((await toolsFrom(server, { folder, env })).includes('build'));
  });
}

test('with copy the project folder is left as it was', async (t) => {
  const { project, folder } = await ready(t, 'copy');
  for (const file of [CLAUDE, CODEX, MCP, '.git/noslop/lock.json'])
    assert.equal(existsSync(join(folder, file)), false, file);
  assert.equal(project.git('status', '--porcelain', '--untracked-files=all'), '');
});

test('the project tells where its environment is, and never starts a second one in silence', async (t) => {
  const { folder, copy, flow } = await ready(t, 'personal');
  assert.ok(flow('status').output.includes(copy.folder));
  assert.match(flow('start').output, /is kept in/);
  for (const use of ['personal', 'copy', 'shared'])
    assert.match(flow('where', '--use', use, ...WORDS).output, /--again/, use);
  assert.equal(existsSync(join(folder, '.git/noslop/setup.json')), false);
  const renewed = flow('draft', '--from', copy.folder).output.match(/^Private setup: (.+)$/m)[1];
  assert.equal(setupIn(renewed).where.use, 'personal');
  const plain = flow('draft').output.match(/^Private setup: (.+)$/m)[1];
  assert.equal(setupIn(plain).where.use, 'personal');
  assert.ok(flow('status').output.includes(plain));
  rmSync(plain, { recursive: true });
  assert.match(flow('status').output, /is gone/);
});

test('a setup of an earlier version is moved aside when the new one is ready', async (t) => {
  const earlier = JSON.stringify({ path: 'new', mainBranch: 'main', records: {} });
  const before = ({ project }) => project.write('.git/noslop/setup.json', earlier);
  const { folder } = await ready(t, 'personal', { before });
  const files = readdirSync(join(folder, '.git/noslop'));
  assert.equal(files.includes('setup.json'), false);
  assert.equal(files.filter((file) => file.startsWith('setup.json.before-')).length, 1);
});

test('a file that the project shares in git is never changed, and the user is told before anything starts', (t) => {
  const shared = '{ "mcpServers": {} }\n';
  const box = localPlace(t, 'personal', { [MCP]: shared });
  for (const step of ['retell', 'confirm', 'tests-today', 'stack', 'choices']) box.save(step);
  const { status, output } = box.consent();
  assert.equal(status, 1);
  assert.match(output, /\.mcp\.json is in git[\s\S]*--use copy/);
  assert.equal(box.project.read(MCP), shared);
  assert.equal(setupIn(box.copy.folder).records.consent, undefined);
});

test('a place that guards the project folder needs an agent', (t) => {
  const box = localPlace(t, 'personal');
  box.answerQuestions();
  const { status, output } = box.consent('none', 'none');
  assert.equal(status, 1);
  assert.match(output, /--use copy --again/);
});
