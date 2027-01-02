import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { hookFiles } from '../skills/noslop-setup/scripts/agent-hooks.mjs';
import { allowTools, placeOfServer, starterOf } from '../skills/noslop-setup/scripts/builds/connect.mjs';
import { readTemplate } from '../skills/noslop-setup/scripts/project-files.mjs';
import { createProject } from './temporary-project.mjs';

const CLAUDE = '.mcp.json';
const CODEX = '.codex/config.toml';
const BUILD = 'mcp__noslop__build';
const OTHER_TOOLS = [
  'mcp__noslop__queue',
  'mcp__noslop__cancel',
  'mcp__noslop__status',
  'mcp__noslop__terminal',
  'mcp__noslop__rules',
  'mcp__noslop__hand_in',
  'mcp__noslop__packages',
];

function connect(project, { agents = ['claude', 'codex'], agentMode = 'gatekeeper', choices = 'personal' } = {}) {
  const read = (file) => (existsSync(join(project.folder, file)) ? project.read(file) : null);
  const files = hookFiles({ agents, hooks: [], agentMode, choices }, readTemplate, read);
  for (const { file, change } of files) project.write(file, change(read(file)));
  return files.map(({ file }) => file);
}

const guardOf = (project, file) =>
  JSON.parse(project.read(file)).hooks.PreToolUse.flatMap(({ hooks }) => hooks)[0].command;

test('the gatekeeper gives both agents the tool, and Codex may use it without a question', (t) => {
  const project = createProject(t);
  connect(project);
  const { command, args } = JSON.parse(project.read(CLAUDE)).mcpServers.noslop;
  assert.equal(command, 'node');
  assert.match(args.join(' '), /server\.mjs/);
  const settings = JSON.parse(project.read('.claude/settings.local.json'));
  assert.deepEqual(settings.enabledMcpjsonServers, ['noslop']);
  assert.ok(settings.permissions.allow.includes(BUILD));
  const toml = project.read(CODEX);
  assert.match(toml, /\[mcp_servers\.noslop\]/);
  assert.match(toml, /\[mcp_servers\.noslop\.tools\.build\]\napproval_mode = "approve"/);
});

test('without the gatekeeper there is no tool', (t) => {
  const project = createProject(t);
  for (const agentMode of ['sandbox', 'local']) connect(project, { agentMode });
  assert.equal(existsSync(join(project.folder, CLAUDE)), false);
  assert.equal(existsSync(join(project.folder, CODEX)), false);
});

test('an agent that was not chosen is not connected', (t) => {
  const project = createProject(t);
  connect(project, { agents: ['codex'] });
  assert.equal(existsSync(join(project.folder, CLAUDE)), false);
  assert.equal(existsSync(join(project.folder, CODEX)), true);
});

test('what the user already has stays, also when it is done twice or taken away', (t) => {
  const project = createProject(t);
  const mine = { mcpServers: { mine: { command: 'mine' } } };
  project.write(CLAUDE, JSON.stringify(mine));
  project.write(CODEX, 'model = "mine"\n\n[mcp_servers.mine]\ncommand = "mine"\n');
  project.write('.claude/settings.local.json', JSON.stringify({ permissions: { allow: ['Read'], deny: ['Bash'] } }));
  connect(project);
  const once = [CLAUDE, CODEX, '.claude/settings.local.json'].map(project.read);
  connect(project);
  assert.deepEqual([CLAUDE, CODEX, '.claude/settings.local.json'].map(project.read), once);
  assert.equal(JSON.parse(once[0]).mcpServers.mine.command, 'mine');
  assert.ok(once[1].startsWith('model = "mine"\n\n[mcp_servers.mine]\ncommand = "mine"\n'));
  connect(project, { agentMode: 'local' });
  assert.deepEqual(JSON.parse(project.read(CLAUDE)), mine);
  assert.equal(project.read(CODEX), 'model = "mine"\n\n[mcp_servers.mine]\ncommand = "mine"\n');
  assert.deepEqual(JSON.parse(project.read('.claude/settings.local.json')).permissions, {
    allow: ['Read'],
    deny: ['Bash'],
  });
});

test('another server with our name is never replaced', (t) => {
  const project = createProject(t);
  project.write(CLAUDE, JSON.stringify({ mcpServers: { noslop: { command: 'other' } } }));
  assert.throws(() => connect(project), /noslop/);
  const second = createProject(t);
  second.write(CODEX, '[mcp_servers.noslop]\ncommand = "other"\n');
  assert.throws(() => connect(second), /noslop/);
});

test('the guard lets the agent read and use the tool, and no other server', (t) => {
  const project = createProject(t);
  connect(project);
  for (const file of ['.claude/settings.local.json', '.codex/hooks.json']) {
    const command = guardOf(project, file);
    const isStopped = (tool) => {
      const given = { pattern: '*', type: tool === 'Grep' ? 'js' : undefined };
      const input = JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input: given });
      const { status, stdout } = spawnSync(command, { cwd: project.folder, input, shell: true, encoding: 'utf8' });
      assert.equal(status, 0);
      return stdout.includes('"deny"');
    };
    for (const tool of ['Read', 'Grep', 'Glob', 'ToolSearch', 'WebFetch', BUILD, ...OTHER_TOOLS])
      assert.equal(isStopped(tool), false, tool);
    for (const tool of ['Bash', 'Write', 'apply_patch', 'mcp__noslop__shell', `x${BUILD}`, `${BUILD}x`])
      assert.equal(isStopped(tool), true, tool);
  }
});

test('the connected program starts from a folder inside the project too', async (t) => {
  const project = createProject(t);
  connect(project);
  const inside = join(project.folder, 'src', 'deep');
  mkdirSync(inside, { recursive: true });
  const { command, args } = JSON.parse(project.read(CLAUDE)).mcpServers.noslop;
  assert.equal(command, 'node');
  const child = project.startInside(args, inside);
  child.stdin.write(`${JSON.stringify({ id: 1, method: 'tools/list' })}\n`);
  const [line] = await once(createInterface({ input: child.stdout }), 'line');
  assert.equal(JSON.parse(line).result.tools[0].name, 'build');
});

const INSIDE = '.claude/skills/noslop-setup/scripts/builds/server.mjs';

test('a skill in the project is named from the project, so that the file works for everyone', () => {
  const inProject = (file) => (file === INSIDE ? 'the server' : null);
  assert.equal(placeOfServer(inProject, `C:/work/project/${INSIDE}`), INSIDE);
});

test('a private copy without the skill gets the full path to it', () => {
  const nothing = () => null;
  assert.equal(placeOfServer(nothing, `C:/work/project/${INSIDE}`), `C:/work/project/${INSIDE}`);
  assert.equal(placeOfServer(nothing, '/somewhere/scripts/builds/server.mjs'), '/somewhere/scripts/builds/server.mjs');
});

test('a folder with an apostrophe in its name does not break the start', (t) => {
  const project = createProject(t);
  const place = `${project.folder}/it's here/server.mjs`;
  project.write("it's here/server.mjs", "console.log('started');");
  const { stdout, stderr } = spawnSync(process.execPath, ['-e', starterOf(place)], {
    cwd: project.folder,
    encoding: 'utf8',
  });
  assert.equal(stdout.trim(), 'started', stderr);
});

for (const [name, text] of Object.entries({
  'single quotes': '[mcp_servers.\'noslop\']\ncommand = "other"\n',
  spaces: '[ mcp_servers . "noslop" ]\ncommand = "other"\n',
  'an inline table': 'mcp_servers = { noslop = { command = "other" } }\n',
  'a table in the table': '[mcp_servers]\nnoslop = { command = "other" }\n',
  'a table after a list': '[mcp_servers]\nmine = { args = ["x"] }\nnoslop = { command = "other" }\n',
  'a table after a list of lists': '[mcp_servers]\nmine = { args = [\n["a,b"]\n] }\nnoslop = { command = "other" }\n',
  'a dotted key': 'mcp_servers.noslop.command = "other"\n',
})) {
  test(`a server with our name is seen when it is written with ${name}`, (t) => {
    const project = createProject(t);
    project.write(CODEX, text);
    assert.throws(() => connect(project), /noslop/);
    assert.equal(project.read(CODEX), text);
  });
}

test('servers in one inline table cannot be added to, so nothing is changed', (t) => {
  const project = createProject(t);
  const text = 'mcp_servers = { mine = { command = "mine" } }\n';
  project.write(CODEX, text);
  assert.throws(() => connect(project), /inline table/);
  assert.equal(project.read(CODEX), text);
});

for (const header of [
  '[projects] # mine',
  '[[projects]]',
  '  [[ projects ]]  # mine',
  '[projects."/a,b"]',
  "[projects.'/a]b'] # mine",
]) {
  test(`our name in the table ${header} is no server`, (t) => {
    const project = createProject(t);
    project.write(CODEX, `[mcp_servers]\nmine = { command = "mine" }\n${header}\nnoslop = "a project"\n`);
    connect(project);
    assert.match(project.read(CODEX), /\[mcp_servers\.noslop\]/);
  });
}

test('our name in another place is no server', (t) => {
  const project = createProject(t);
  project.write(CODEX, '[projects."/work/noslop"]\ntrust_level = "trusted"\n');
  connect(project);
  assert.match(project.read(CODEX), /\[mcp_servers\.noslop\]/);
});

test('what the user wrote after our lines is not joined with the line before them', (t) => {
  const project = createProject(t);
  project.write(CODEX, 'model = "mine"');
  connect(project);
  project.write(CODEX, `${project.read(CODEX)}[mine]\nkey = 1\n`);
  connect(project, { agentMode: 'local' });
  assert.equal(project.read(CODEX), 'model = "mine"\n[mine]\nkey = 1\n');
});

test('empty lists that the user wrote are not taken away', () => {
  for (const mine of [{ permissions: { allow: [] }, enabledMcpjsonServers: [] }, { permissions: {} }]) {
    assert.deepEqual(JSON.parse(allowTools(JSON.stringify(mine), false)), mine);
  }
});
