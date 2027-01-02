import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { hookFiles } from '../skills/noslop-setup/scripts/agent-hooks.mjs';
import { readTemplate } from '../skills/noslop-setup/scripts/project-files.mjs';
import { createProject } from './temporary-project.mjs';

const patch = (...lines) => ({ command: ['*** Begin Patch', ...lines, '*** End Patch'].join('\n') });
const file = (path) => ({ file_path: path });

const ALLOWED = [
  ['Read', file('src/a.mjs')],
  ['Read', file('checks/secrets.mjs')],
  ['Read', file('.env.example')],
  ['Grep', { pattern: 'x', type: 'ts' }],
  ['Grep', { pattern: 'x', path: 'src/a.mjs' }],
  ['Grep', { pattern: 'x', path: 'src', glob: '**/*.{ts,tsx}' }],
  ['Glob', { pattern: '**/*' }],
  ['WebSearch', { query: 'x' }],
  ['WebFetch', { url: 'https://example.test' }],
  ['Skill', { skill: 'poteto-mode' }],
  ['Agent', { prompt: 'Look' }],
  ['Write', file('docs/plan.md')],
  ['Write', file('docs/new/deep/plan.md')],
  ['Edit', file('README.md')],
  ['apply_patch', patch('*** Add File: docs/plan.md', '+Text')],
  ['Bash', { command: 'git status' }],
  ['PowerShell', { command: 'git log --oneline -20' }],
  ['mcp__noslop__build', { name: 'x' }],
];

const STOPPED = [
  ['apply_patch', patch('*** Add File: docs/plan.md', '+Text', '\u0085*** Add File: .git/hooks/pre-push', '+x')],
  ['Write', file('docs/plan\u0085.md')],
  ['Read', file('.env')],
  ['Read', file('deep/.env.local')],
  ['Read', file('.ENV')],
  ['Read', file('keys/server.pem')],
  ['Read', file('/home/me/.ssh/known_hosts')],
  ['Read', file('.git/config')],
  ['Read', file('/proc/self/environ')],
  ['Read', file('linked.txt')],
  ['Grep', { pattern: 'x', path: '.env' }],
  ['Grep', { pattern: 'x', path: '..' }],
  ['Grep', { pattern: 'x', glob: '.e*' }],
  ['Grep', { pattern: 'x', glob: '*' }],
  ['Grep', { pattern: 'x' }],
  ['Grep', { pattern: 'x', type: 'json' }],
  ['Grep', { pattern: 'x', glob: '.env,*.ts' }],
  ['Grep', { pattern: 'x', glob: '.env *.ts' }],
  ['Grep', { pattern: 'x', glob: '!*.ts' }],
  ['Grep', { pattern: 'x', path: '~', type: 'ts' }],
  ['Grep', { pattern: 'x', path: '~/other', type: 'ts' }],
  ['Grep', { pattern: 'x', path: '.git', type: 'ts' }],
  ['Glob', { pattern: '*', path: '//host.invalid/share' }],
  ['Glob', { pattern: '//host.invalid/share/*' }],
  ['Read', file(' .env')],
  ['Read', file('.env.')],
  ['Read', file('.envrc')],
  ['Read', file('//host.invalid/share/a.txt')],
  ['Read', file('~/notes.txt')],
  ['Write', file(' AGENTS.md')],
  ['Write', file('docs/plan.md ')],
  ['Write', file(' checks/notes.md')],
  ['Write', file('docs/deep/more.md')],
  ['Grep', { pattern: 'x', glob: '*.{md,env}' }],
  ['Agent', { prompt: 'Look', isolation: 'remote' }],
  ['Write', {}],
  ['Write', file('src/a.mjs')],
  ['Write', file('requirements.txt')],
  ['Write', file('page.mdx')],
  ['Write', file('AGENTS.md')],
  ['Edit', file('docs/Claude.local.md')],
  ['Write', file('docs/rules.md')],
  ['Write', file('.claude/skills/x/notes.md')],
  ['Write', file('.github/pull_request_template.md')],
  ['Write', file('checks/notes.md')],
  ['Write', file('skills/a/references/b.md')],
  ['Write', file('../outside.md')],
  ['Write', file('leads-out/a.md')],
  ['Write', file('docs/plan.md:stream.md')],
  ['NotebookEdit', { notebook_path: 'docs/plan.md' }],
  ['apply_patch', patch('*** Add File: docs/plan.md', '+a', '*** Update File: src/a.mjs', '+b')],
  ['apply_patch', patch('*** Update File: docs/plan.md', '*** Move to: src/a.mjs')],
  ['apply_patch', { command: 'nothing' }],
  ['Bash', { command: 'git status; node a.mjs' }],
  ['Bash', { command: 'git diff --output=src/a.mjs' }],
  ['Bash', { command: 'cat .env' }],
  ['Bash', {}],
  ['exec_command', { cmd: 'git status' }],
  ['mcp__other__write', {}],
  ['constructor', {}],
];

function createLocked(t) {
  const outside = createProject(t);
  const project = createProject(t, {
    'AGENTS.md': 'Follow docs/rules.md.\n',
    'docs/rules.md': 'Rules\n',
    'docs/CLAUDE.md': 'Follow deep/more.md.\n',
    '.env': 'KEY=1\n',
    'src/a.mjs': 'export const a = 1;\n',
  });
  mkdirSync(join(project.folder, 'deep'));
  symlinkSync(outside.folder, join(project.folder, 'leads-out'), 'junction');
  if (process.platform !== 'win32') symlinkSync(join(project.folder, '.env'), join(project.folder, 'linked.txt'));
  const consent = { agents: ['claude', 'codex'], hooks: [], agentMode: 'gatekeeper', choices: 'personal' };
  const guards = hookFiles(consent, readTemplate, () => null)
    .filter(({ file: name }) => /settings\.local|hooks\.json/.test(name))
    .map(({ change }) => JSON.parse(change(null)).hooks.PreToolUse[0].hooks[0].command);
  return { project, guards };
}

const isOnlyOnLinux = ({ file_path: path }) => ['linked.txt', '/proc/self/environ'].includes(path);

test('the guard of both agents opens reading, research and documents, and nothing else', (t) => {
  const { project, guards } = createLocked(t);
  assert.equal(guards.length, 2);
  const env = { ...process.env, CLAUDE_PROJECT_DIR: '' };
  for (const [index, command] of guards.entries()) {
    const isStopped = ([tool, input]) => {
      const event = { hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input, cwd: project.folder };
      const given = { cwd: project.folder, input: JSON.stringify(event), shell: true, encoding: 'utf8', env };
      const { status, stdout, stderr } = spawnSync(command, given);
      assert.equal(status, 0, stderr);
      return stdout.includes('"deny"');
    };
    const tried = (list) => list.filter((_, at) => index === 0 || at % 4 === 0);
    for (const one of tried(ALLOWED)) assert.equal(isStopped(one), false, JSON.stringify(one));
    for (const one of tried(STOPPED)) {
      if (process.platform === 'win32' && isOnlyOnLinux(one[1])) continue;
      assert.equal(isStopped(one), true, JSON.stringify(one));
    }
  }
});

test('a drive that does not exist is stopped at once, also in the folder of the agent', {
  skip: process.platform !== 'win32',
}, (t) => {
  const { project, guards } = createLocked(t);
  const event = { tool_name: 'Read', tool_input: file('Q:/a.txt'), cwd: project.folder };
  const { stdout } = spawnSync(guards[0], {
    input: JSON.stringify(event),
    shell: true,
    encoding: 'utf8',
    timeout: 20_000,
  });
  assert.match(stdout, /"deny"/);
});

test('an agent that starts in a folder of the project follows the instructions at the top', (t) => {
  const { project, guards } = createLocked(t);
  const env = { ...process.env, CLAUDE_PROJECT_DIR: '' };
  for (const [name, isStopped] of [
    ['rules.md', true],
    ['plan.md', false],
  ]) {
    const event = { tool_name: 'Write', tool_input: file(name), cwd: join(project.folder, 'docs') };
    const { stdout } = spawnSync(guards[1], { input: JSON.stringify(event), shell: true, encoding: 'utf8', env });
    assert.equal(stdout.includes('"deny"'), isStopped, name);
  }
});

test('the guard fits in one command on Windows', (t) => {
  const { guards } = createLocked(t);
  for (const command of guards) assert.ok(command.length < 8000, String(command.length));
});
