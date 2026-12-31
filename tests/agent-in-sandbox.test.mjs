import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readAllFirst } from '../skills/noslop-setup/templates/shared/checks/agents/start.mjs';

const TEMPLATE = '../skills/noslop-setup/templates/shared/checks/';
const COMMAND = fileURLToPath(new URL(`${TEMPLATE}agents/run-agent.mjs`, import.meta.url));
const TASK = 'Fix the cart.\n--limit 99 "quoted" $HOME\n';
const WORKING_FOLDER = '/home/agent/the shop';
const CONTROL_CHARACTERS = /(?![\n\t\r])\p{Cc}|\r(?!\n)/u;
const ASK = ['--sandbox', 'shop', '--task', 'task.txt', '--limit', '2'];
const ASK_CODEX = ['--sandbox', 'shop', '--task', 'task.txt'];
const UNGUESSABLE = /[\w.-]*[0-9a-f]{8}[\w.-]*/i;
const FAKE_SBX = `
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [folder, ...args] = process.argv.slice(2);
let input = '';
for await (const chunk of process.stdin) input += chunk;
appendFileSync(join(folder, 'calls'), JSON.stringify({ args, input }) + '\\n');
const answers = JSON.parse(readFileSync(join(folder, 'answers.json'), 'utf8'));
const said = [...args, input].join(' ');
const name = said.match(/[\\w.-]*[0-9a-f]{8}[\\w.-]*/i)?.[0];
const step = said.includes('/run/sandbox/source') ? 'source' : /\\b(rm|unlink)/.test(said) ? 'remove' : 'make';
const kind = args[0] === 'ls' ? 'ls' : answers.isProof ? step : 'agent';
const answer = answers[kind] ?? {};
if (answers.leaks && kind === 'make') writeFileSync(join(answers.project, name), '');
process.stdout.write(answer.stdout ?? '');
process.stderr.write(answer.stderr ?? '');
process.exitCode = answer.exit ?? 0;
`;

function testEach(title, table, check) {
  test(title, async (t) => {
    for (const row of table) {
      await t.test(JSON.stringify(row.slice(0, 1)), (t) => check(t, ...row));
    }
  });
}

function setUp(t, given) {
  const { entry = {}, ...answers } = given ?? {};
  const root = fs.realpathSync.native(fs.mkdtempSync(join(tmpdir(), 'noslop agent ')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const project = join(root, 'my shop');
  const link = join(root, 'link to shop');
  fs.mkdirSync(project);
  fs.symlinkSync(project, link, 'junction');
  fs.writeFileSync(join(project, 'task.txt'), TASK);
  fs.writeFileSync(join(project, 'empty.txt'), '');
  fs.writeFileSync(join(root, 'fake sbx.mjs'), FAKE_SBX);
  const sandbox = {
    name: 'shop',
    agent: 'claude',
    mounts: [`${project}:/run/sandbox/source:ro`],
    workspaces: [project],
    effective_working_dir: WORKING_FOLDER,
    ...(typeof entry === 'function' ? entry({ project, link, root }) : entry),
  };
  const all = { ls: { stdout: JSON.stringify([sandbox]) }, project, ...answers };
  fs.writeFileSync(join(root, 'answers.json'), JSON.stringify(all));
  const fake = JSON.stringify([process.execPath, join(root, 'fake sbx.mjs'), root]);
  const run = (args, { cwd = project, sbx = fake } = {}) => {
    const env = { ...process.env, NOSLOP_SBX: sbx };
    const done = spawnSync(process.execPath, [COMMAND, ...args], { cwd, env, encoding: 'utf8' });
    return { status: done.status, stdout: done.stdout, output: `${done.stdout}${done.stderr}` };
  };
  const log = join(root, 'calls');
  fs.writeFileSync(log, '');
  const lines = () => fs.readFileSync(log, 'utf8').split('\n').filter(Boolean);
  const calls = () => lines().map((line) => JSON.parse(line));
  return { project, link, run, calls };
}

const STOPS = [
  ['sbx is missing', {}, ASK, /sbx/, { sbx: JSON.stringify(['no-such-program-sbx']) }],
  ['sbx fails', { ls: { exit: 1 } }, ASK, /sbx/],
  ['the answer is not JSON', { ls: { stdout: 'not json' } }, ASK, /sbx/],
  ['the answer is not a list', { ls: { stdout: '{"name":"shop"}' } }, ASK, /sbx/],
  ['the sandbox is not there', { entry: { name: 'other' } }, ASK, /shop/],
  ['another agent', { entry: { agent: 'gemini' } }, ASK, /claude.*codex|codex.*claude/i],
  ['another project', { entry: ({ root }) => ({ workspaces: [root] }) }, ASK, /project|folder|workspace/i],
  ['no mount', { entry: { mounts: [] } }, ASK, /sbx create --clone/],
  ['a writable mount', { entry: { mounts: ['/a:/b:ro', '/c:/d'] } }, ASK, /sbx create --clone/],
  ['no task', {}, ['--sandbox', 'shop', '--limit', '2'], /--task/],
  ['a missing task file', {}, [...ASK, '--task', 'none.txt'], /task/i],
  ['an empty task file', {}, [...ASK, '--task', 'empty.txt'], /task/i],
  ...['0', '-1', '10.5', 'two'].map((limit) => [`limit ${limit}`, {}, [...ASK, `--limit=${limit}`], /--limit/]),
  ...['0', '241', '1.5', 'ten'].map((time) => [`minutes ${time}`, {}, [...ASK, `--minutes=${time}`], /--minutes/]),
  ['an unknown option', {}, [...ASK, '--fast'], /--fast/],
  ['claude without a limit', {}, ASK_CODEX, /--limit/],
  ['codex with a limit', { entry: { agent: 'codex' } }, ASK, /--minutes/],
];
testEach('it stops with what to do, and starts no agent, when', STOPS, (t, _, answers, args, message, how) => {
  const { run, calls } = setUp(t, answers);
  const { status, output } = run(args, how);
  assert.equal(status, 2, output);
  assert.match(output, message);
  const started = calls().filter((call) => call.args[0] !== 'ls');
  assert.deepEqual(started, []);
});

const NOT_NAMES = [['-rf'], ['.hidden'], ['a shop'], ['shop;ls'], ['../shop'], ['']];
testEach('a name that is no sandbox name is refused before sbx starts', NOT_NAMES, (t, name) => {
  const { run, calls } = setUp(t);
  const { status, output } = run([`--sandbox=${name}`, '--task', 'task.txt', '--limit', '2']);
  assert.equal(status, 2, output);
  assert.match(output, /sandbox/i);
  assert.deepEqual(calls(), []);
});

const IN_CAPITALS = ({ project }) => ({ workspaces: [project.toUpperCase()] });
const PLACES = [
  ['started through a link', {}, ({ link }) => link, 0],
  ['a link as workspace', { entry: ({ link }) => ({ workspaces: ['/elsewhere', link] }) }, null, 0],
  ['other capitals', { entry: IN_CAPITALS }, null, process.platform === 'win32' ? 0 : 2],
];
testEach('the project is found by its real path', PLACES, (t, _, answers, startIn, expected) => {
  const project = setUp(t, answers);
  const { status, output } = project.run(ASK, { cwd: startIn?.(project) });
  assert.equal(status, expected, output);
});

const CLAUDE = ['claude', '-p', '--dangerously-skip-permissions', '--max-budget-usd'];
const CODEX = ['codex', 'exec', '--dangerously-bypass-approvals-and-sandbox'];
const STARTS = [
  ['claude', ASK, '1800', [...CLAUDE, '2']],
  ['claude', [...ASK, '--limit=10', '--minutes', '1', '--model', 'm-1'], '60', [...CLAUDE, '10', '--model', 'm-1']],
  ['codex', ASK_CODEX, '1800', [...CODEX, '-']],
  ['codex', [...ASK_CODEX, '--minutes', '240', '--model', 'm-2'], '14400', [...CODEX, '--model', 'm-2', '-']],
];
testEach('the agent gets exact arguments and the task on stdin', STARTS, (t, agent, args, seconds, command) => {
  const { run, calls } = setUp(t, { entry: { agent }, agent: { stdout: 'All done.\n' } });
  const { status, stdout, output } = run(args);
  assert.equal(status, 0, output);
  const start = ['exec', '-i', '-w', WORKING_FOLDER, 'shop'];
  const limited = readAllFirst(['timeout', '--kill-after=30', seconds, ...command]);
  const given = calls().map((call) => call.args);
  assert.deepEqual(given[0], ['ls', '--json']);
  assert.deepEqual(given.slice(1), [[...start, ...limited]]);
  assert.equal(calls()[1].input, TASK);
  assert.match(stdout, /All done\.[\s\S]*sbx exec shop true\s*\n\s*git fetch sandbox-shop/);
  assert.match(output, /not checked yet.*directly on (the|your) computer/is);
  assert.doesNotMatch(stdout, /not tried/i);
});

const ENDS_EARLY = [
  ['reads everything', ['cat'], TASK, 0],
  ['reads nothing', ['true'], '', 0],
  ['breaks at once', ['sh', '-c', 'echo Out of tokens; exit 7'], 'Out of tokens\n', 7],
];
testEach('nothing of the task is left unread when the agent', ENDS_EARLY, (_t, _name, command, said, code) => {
  const shell = ['-c', '"$@"; echo "ended with $?"; cat', 'sh', ...readAllFirst(command)];
  const { stdout } = spawnSync('sh', shell, { encoding: 'utf8', input: TASK });
  assert.equal(stdout, `${said}ended with ${code}\n`);
});

const ENDS = Object.entries({ 124: /time limit/i, 137: /time limit/i, 125: /could not start/i, 113: /\b113\b/ });
testEach('the exit code says how the agent ended', ENDS, (t, exit, reason) => {
  const { status, output } = setUp(t, { agent: { exit: Number(exit) } }).run(ASK);
  assert.equal(status, 1, output);
  assert.match(output, reason);
});

test('the answer is printed without control characters', (t) => {
  const stdout = 'a \u001b[31mred\u001b[0m\u0007 line\n\tnext\rover\u0000\u009b2J\u007f\n';
  const { output } = setUp(t, { agent: { stdout, stderr: '\u001b]0;title\u0007' } }).run(ASK);
  assert.match(output, /a .*red.* line\n\tnext.*over/);
  assert.doesNotMatch(output, CONTROL_CHARACTERS);
});

const CANNOT_WRITE = { isProof: true, source: { exit: 1 } };
const PROOFS = [
  ['both hold', CANNOT_WRITE, 0, /\./],
  ['the source can be written', { isProof: true }, 1, /source|project/i],
  ['the source command cannot run', { isProof: true, source: { exit: 125 } }, 1, /nothing is proven/i],
  ['the second command cannot run', { ...CANNOT_WRITE, make: { exit: 125 } }, 1, /nothing is proven/i],
  ['the file appears on the computer', { ...CANNOT_WRITE, leaks: true }, 1, /[0-9a-f]{8}/i],
];
testEach('--prove shows whether the sandbox can change the project', PROOFS, (t, _, answers, expected, message) => {
  const { project, run, calls } = setUp(t, answers);
  const { status, stdout, output } = run(['--sandbox', 'shop', '--prove']);
  assert.equal(status, expected, output);
  assert.match(output, message);
  const inside = calls().slice(1);
  const isInSandbox = (call) => call.args[0] === 'exec' && call.args.includes('shop');
  assert.ok(inside.every(isInSandbox), output);
  const names = inside.map((call) => `${call.args.join(' ')} ${call.input}`.match(UNGUESSABLE)?.[0]);
  assert.ok(names[0], 'the file name cannot be guessed');
  if (expected === 0) {
    assert.equal(stdout.match(/\.(\s|$)/g)?.length, 2, output);
    assert.equal(inside.length, 3);
    assert.equal(names[2], names[1]);
    assert.match(inside[2].args.join(' '), /\b(rm|unlink)/);
  }
  if (answers.leaks) {
    assert.ok(output.includes(names[1]) && fs.existsSync(join(project, names[1])), output);
  }
});
