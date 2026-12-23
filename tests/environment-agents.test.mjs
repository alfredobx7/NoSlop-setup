import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { createWithFiles, openEnvironment } from './environment-dashboard.mjs';

const command = (text, more = {}) => ({ hooks: [{ type: 'command', command: text, ...more }] });

test('hooks for Claude Code come from the project, the local file, the home folder and plugins', async (t) => {
  const project = createWithFiles(t, {
    '.claude/settings.json': {
      hooks: { PreToolUse: [{ matcher: 'Bash', ...command('echo shared', { timeout: 7 }) }] },
    },
    '.claude/settings.local.json': { hooks: { Stop: [command('echo local')] } },
  });
  const { inGroup } = await openEnvironment(t, project, ({ folder }) => ({
    '.claude/settings.json': {
      enabledPlugins: { 'one@shop': true, 'off@shop': false, 'gone@shop': true },
      hooks: { SessionStart: [command('echo home')] },
    },
    '.claude/plugins/installed_plugins.json': {
      plugins: {
        'one@shop': [{ scope: 'user', installPath: join(folder, 'plugin'), version: '1.2.0' }],
        'off@shop': [{ scope: 'user', installPath: join(folder, 'plugin'), version: '9.9.9' }],
      },
    },
  }));
  const rows = inGroup('Claude Code');
  const bash = rows.find(({ name }) => name === 'PreToolUse: Bash');
  assert.equal(bash.state, 'passed');
  assert.match(bash.body, /Longest time: 7 s/);
  assert.match(bash.body, /\.claude\/settings\.json/);
  assert.ok(rows.some(({ summary, body }) => summary === 'echo local' && body.includes('settings.local.json')));
  assert.ok(rows.some(({ summary, body }) => summary === 'echo home' && body.includes('~/.claude/settings.json')));
  const gone = rows.find(({ name }) => name === 'plugin gone@shop');
  assert.equal(gone.state, 'warned');
  assert.equal(
    rows.some(({ body }) => body.includes('9.9.9')),
    false,
  );
});

test('the hooks of a plugin are read from its own files', async (t) => {
  const project = createWithFiles(t, {
    'plugin/hooks/hooks.json': { hooks: { PostToolUse: [{ matcher: 'Edit', ...command('echo usual') }] } },
    'plugin/.claude-plugin/plugin.json': { name: 'one', hooks: { Stop: [command('echo inline')] } },
  });
  const { inGroup } = await openEnvironment(t, project, ({ folder }) => ({
    '.claude/settings.json': { enabledPlugins: { 'one@shop': true } },
    '.claude/plugins/installed_plugins.json': {
      plugins: { 'one@shop': [{ scope: 'user', installPath: join(folder, 'plugin'), version: '1.2.0' }] },
    },
  }));
  assert.deepEqual(
    inGroup('Claude Code').map(({ name, summary }) => [name, summary]),
    [
      ['PostToolUse: Edit', 'echo usual'],
      ['Stop', 'echo inline'],
    ],
  );
  assert.match(inGroup('Claude Code')[0].body, /plugin one@shop 1\.2\.0/);
});

test('disableAllHooks makes the hooks a problem, and the strongest file decides', async (t) => {
  const settings = { disableAllHooks: true, hooks: { Stop: [command('echo stop')] } };
  const project = createWithFiles(t, { '.claude/settings.json': settings });
  const off = await openEnvironment(t, project);
  assert.equal(off.inGroup('Claude Code')[0].state, 'failed');
  assert.match(off.inGroup('Claude Code')[0].summary, /"disableAllHooks" is true in \.claude\/settings\.json/);
  project.write('.claude/settings.local.json', JSON.stringify({ disableAllHooks: false }));
  const on = await openEnvironment(t, project);
  assert.equal(on.inGroup('Claude Code')[0].state, 'passed');
});

test('a hook whose script is gone is a problem', async (t) => {
  const hooks = {
    Stop: [command('node "$CLAUDE_PROJECT_DIR/hooks/gone.mjs"'), command('node "$CLAUDE_PROJECT_DIR/hooks/here.mjs"')],
  };
  const project = createWithFiles(t, { 'hooks/here.mjs': '\n', '.claude/settings.json': { hooks } });
  const [gone, here] = (await openEnvironment(t, project)).inGroup('Claude Code');
  assert.equal(gone.state, 'failed');
  assert.match(gone.summary, /hooks\/gone\.mjs does not exist/);
  assert.equal(here.state, 'passed');
});

test('hooks for Codex, Cursor and Gemini CLI are read in the shape of each agent', async (t) => {
  const project = createWithFiles(t, {
    '.codex/hooks.json': { hooks: { Stop: [command('echo codex', { timeout: 5 })] } },
    'format.sh': 'echo format\n',
    '.cursor/hooks.json': { version: 1, hooks: { afterFileEdit: [{ command: './format.sh' }] } },
    '.gemini/settings.json':
      '{\n// mine\n"hooks": { "BeforeTool": [{ "matcher": "x", "hooks": [{ "type": "command", "command": "echo gemini", "timeout": 5000 }] }] } }',
  });
  const { inGroup, text } = await openEnvironment(t, project, {
    '.codex/config.toml': '[hooks]\n[[hooks.Stop]]\n[[hooks.Stop.hooks]]\ntype = "command"\ncommand = "echo home"\n',
  });
  assert.deepEqual(
    inGroup('Codex').map(({ summary }) => summary),
    ['echo codex', 'echo home'],
  );
  assert.match(text, /approved the hook with \/hooks\. This page cannot see if you have/);
  assert.equal(inGroup('Cursor')[0].name, 'afterFileEdit');
  assert.equal(inGroup('Cursor')[0].summary, './format.sh');
  assert.equal(inGroup('Gemini CLI')[0].name, 'BeforeTool: x');
  assert.match(inGroup('Gemini CLI')[0].body, /Longest time: 5000 ms/);
});

test('what the page does not understand is not known, and is never called on', async (t) => {
  const project = createWithFiles(t, {
    '.claude/settings.json': {
      hooks: {
        Stop: { command: 'echo wrong shape' },
        SessionStart: [{ hooks: [{ type: 'new' }] }],
        PreToolUze: [command('echo wrong name')],
      },
    },
    '.claude/settings.local.json': '{ "hooks": ',
  });
  const { inGroup } = await openEnvironment(t, project);
  assert.deepEqual(
    inGroup('Claude Code').map(({ name, state }) => [name, state]),
    [
      ['.claude/settings.local.json', 'failed'],
      ['Stop', 'warned'],
      ['SessionStart', 'warned'],
      ['PreToolUze', 'warned'],
    ],
  );
});
