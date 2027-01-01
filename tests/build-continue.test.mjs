import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, existsSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Repository } from '../checks/git.mjs';
import { readBuild, saveBuild } from '../skills/noslop-setup/scripts/builds/records.mjs';
import { claimTurn } from '../skills/noslop-setup/scripts/builds/turn.mjs';
import { GOOD, readLog, settingsWith } from './gatekeeper-checks-scene.mjs';
import { branchOnOrigin, MESSAGE, PULL_REQUEST, putOnGitHub } from './gatekeeper-publish-scene.mjs';
import { agentRuns, REVIEWER, reviewScene } from './gatekeeper-reviewer-scene.mjs';
import { assertRefused, LOCKED_TEST, Scene } from './gatekeeper-scene.mjs';

const NAME = 'sum';
const TASK_TEXT = 'Add a sum of two numbers';
const REASON = 'The cart total is wrong on line 3';
const WEAKER = { [LOCKED_TEST]: 'weaker\n' };
const HOW_TO_GO_ON = [/\buser\b/i, /same name/i, /continue: true/];

const SKILL = fileURLToPath(new URL('../skills/noslop-setup/', import.meta.url));
const CHECKS = join(SKILL, 'templates', 'shared', 'checks');
const TESTS = { [LOCKED_TEST]: 'locked\n' };

const APPROVED_SETUP = `export * from './real-record.mjs';
const consent = { state: 'done', agentMode: 'gatekeeper', agents: ['claude', 'codex'], hooks: [] };
export const readSetup = () => ({ path: 'new', mainBranch: 'main', records: { consent } });
`;

const FAKE_AGENT = `import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../', import.meta.url));
const sandbox = join(root, 'sandbox');
const args = process.argv.slice(2);
const text = readFileSync(args[args.indexOf('--task') + 1], 'utf8');
const calls = join(root, 'agent-calls.jsonl');
appendFileSync(calls, JSON.stringify({ args, text }) + '\\n');
const number = readFileSync(calls, 'utf8').trim().split('\\n').length;
const { tests, code, breaksOn } = JSON.parse(readFileSync(join(root, 'agent.json'), 'utf8'));
if (breaksOn === 'every call' || breaksOn.includes(number)) {
  console.error('The agent was interrupted');
  process.exit(1);
}
const git = (...given) => execFileSync('git', given, { cwd: sandbox });
git('fetch', '--quiet', 'origin');
git('reset', '--quiet', '--hard', 'origin/main');
for (const [path, content] of Object.entries(text.includes('Write only the tests') ? tests : code)) {
  mkdirSync(dirname(join(sandbox, path)), { recursive: true });
  writeFileSync(join(sandbox, path), content);
}
git('add', '--all');
git('commit', '--quiet', '--cleanup=verbatim', '--message', ${JSON.stringify(MESSAGE)});
`;

const OLDER_JUDGE = `import { parseArgs } from 'node:util';
try {
  const { positionals } = parseArgs({
    options: { publish: { type: 'boolean' }, local: { type: 'boolean' } },
    allowPositionals: true,
  });
  if (positionals.length !== 1) throw new Error('it needs one task');
  console.error('The task "' + positionals[0] + '" is stopped: no attempt is left of 3, so nothing was judged.');
  process.exitCode = 1;
} catch (error) {
  console.error('Nothing was started: ' + error.message);
  process.exitCode = 2;
}
`;

const agentWill = (scene, { code = {}, tests = TESTS, breaksOn = [] } = {}) =>
  scene.write('agent.json', JSON.stringify({ code: { ...TESTS, ...code }, tests, breaksOn }));

function agentCalls(scene) {
  const path = scene.at('agent-calls.jsonl');
  const text = existsSync(path) ? readFileSync(path, 'utf8') : '';
  return text
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

const repositoryOf = (scene) => new Repository(scene.at('project'));
const recordOf = (scene) => readBuild(repositoryOf(scene), NAME);
const saveRecord = (scene, changes) =>
  saveBuild(repositoryOf(scene), {
    name: NAME,
    task: TASK_TEXT,
    agent: 'claude',
    box: 'box',
    starts: 1,
    ...changes,
  });

const settingsFor = (attempts) =>
  settingsWith({
    sandbox: undefined,
    gatekeeper: { ...(attempts ? { attempts } : {}), reviewer: { sandbox: REVIEWER } },
  });

const judged = (scene) =>
  readLog(scene).filter(({ task, step, result }) => task === NAME && step === 'locked tests' && result === 'stopped');

const startedRounds = (scene) =>
  readLog(scene).filter((line) => line.result !== 'stopped' && /new round/i.test(JSON.stringify(line)));

function savedAttempts(scene) {
  const folder = scene.memory('attempts');
  const files = readdirSync(folder, { withFileTypes: true, recursive: true }).filter((entry) => entry.isFile());
  return files.map(({ parentPath, name }) => [join(parentPath, name), readFileSync(join(parentPath, name), 'utf8')]);
}

const judgeByHand = (scene) => scene.start('judge.mjs', [NAME, '--publish']);

function installSkill(scene) {
  cpSync(SKILL, scene.at('skill'), { recursive: true });
  const flow = scene.at('skill', 'scripts', 'flow');
  renameSync(join(flow, 'record.mjs'), join(flow, 'real-record.mjs'));
  scene.write('skill/scripts/flow/record.mjs', APPROVED_SETUP);
  scene.write('skill/scripts/work.mjs', FAKE_AGENT);
  scene.git('project', ['pull', '--quiet', '--ff-only']);
  scene.git('sandbox', ['checkout', '--quiet', '-b', NAME]);
  agentWill(scene, { code: WEAKER });
  return scene;
}

function buildScene(t, attempts) {
  const scene = new Scene(t);
  cpSync(CHECKS, scene.at('origin', 'checks'), { recursive: true });
  scene.commit('origin', { 'checks/settings.json': settingsFor(attempts) });
  return installSkill(scene);
}

function commitInSandbox(scene, files) {
  scene.git('sandbox', ['fetch', '--quiet', 'origin']);
  scene.git('sandbox', ['reset', '--quiet', '--hard', 'origin/main']);
  scene.commit('sandbox', files);
}

function useUpAllTries(scene, { attempts = 3, ...changes } = {}) {
  commitInSandbox(scene, TESTS);
  const locked = scene.start('lock.mjs', [NAME, '--from', `box/${NAME}`, '--tests', LOCKED_TEST]);
  assert.equal(locked.status, 0, locked.output);
  commitInSandbox(scene, WEAKER);
  for (let attempt = 1; attempt <= attempts; attempt += 1) judgeByHand(scene);
  assert.equal(judged(scene).length, attempts);
  saveRecord(scene, { state: 'stopped', problem: REASON, refused: { code: attempts }, ...changes });
  return scene;
}

const stoppedScene = (t, { attempts, ...changes } = {}) =>
  useUpAllTries(buildScene(t, attempts), { attempts, ...changes });

function installOlderChecks(scene) {
  rmSync(scene.at('project', 'checks', 'gatekeeper'), { recursive: true });
  scene.write('project/checks/gatekeeper/judge.mjs', OLDER_JUDGE);
}

const updateChecks = (scene) => cpSync(CHECKS, scene.at('project', 'checks'), { recursive: true });

async function callBuild(scene, given = {}) {
  const server = scene.at('skill', 'scripts', 'builds', 'server.mjs');
  const child = spawn(process.execPath, [server], { cwd: scene.at('project'), env: scene.env });
  const params = { name: 'build', arguments: { name: NAME, ...given } };
  const answered = once(createInterface({ input: child.stdout }), 'line');
  child.stdin.end(`${JSON.stringify({ id: 1, method: 'tools/call', params })}\n`);
  const [line] = await answered;
  const { result } = JSON.parse(line);
  return { text: result.content[0].text, isError: Boolean(result.isError) };
}

const goOn = (scene, more = {}) => callBuild(scene, { continue: true, ...more });

const valueAfter = (args, option) => args[args.indexOf(option) + 1];
const isForTests = ({ text }) => text.includes('Write only the tests');

test('goes on with the code in the same sandbox, with the same task, agent and locked tests', async (t) => {
  const scene = stoppedScene(t, { agent: 'codex' });
  const lock = readFileSync(scene.memory('locks', 'sum.json'), 'utf8');
  const { text } = await goOn(scene);
  const calls = agentCalls(scene);
  assert.equal(calls.length, 3, text);
  for (const call of calls) {
    assert.equal(isForTests(call), false);
    assert.equal(valueAfter(call.args, '--resume'), 'box');
    assert.equal(valueAfter(call.args, '--agent'), 'codex');
    assert.ok(call.text.includes(TASK_TEXT));
  }
  assert.ok(calls[0].text.includes(REASON), 'The agent did not get the last reason of the reviewer');
  assert.match(calls[1].text, /locked tests/);
  assert.equal(readFileSync(scene.memory('locks', 'sum.json'), 'utf8'), lock);
  assert.equal(recordOf(scene).state, 'stopped');
});

test('goes back to the tests when the tests were refused, and gives exactly three new tries', async (t) => {
  const scene = buildScene(t);
  saveRecord(scene, { state: 'tests', agent: 'claude' });
  agentWill(scene, { tests: { 'src/wrong.mjs': 'export {};\n' } });
  const stopped = await callBuild(scene);
  assert.equal(agentCalls(scene).length, 3);
  for (const words of HOW_TO_GO_ON) assert.match(stopped.text, words);
  await goOn(scene);
  const calls = agentCalls(scene);
  assert.equal(calls.length, 6);
  assert.ok(calls.every(isForTests));
  assert.match(calls[3].text, /sent back[\s\S]*src\/wrong\.mjs/);
  assert.equal(recordOf(scene).state, 'stopped');
  agentWill(scene, { code: WEAKER });
  await goOn(scene);
  assert.deepEqual(agentCalls(scene).slice(6).map(isForTests), [true, false, false, false]);
  assert.equal(judged(scene).length, 3);
});

test('refused code goes back to the code, also when the tests were refused before', async (t) => {
  const scene = stoppedScene(t, { refused: { tests: 2, code: 3 } });
  await goOn(scene);
  assert.deepEqual(agentCalls(scene).map(isForTests), [false, false, false]);
});

test('the same task text and the same agent may be given again', async (t) => {
  const scene = stoppedScene(t, { attempts: 1 });
  await goOn(scene, { task: TASK_TEXT, agent: 'claude' });
  assert.equal(agentCalls(scene).length, 1);
});

test('an interruption and ordinary calls go on in the same round, without more tries', async (t) => {
  const scene = stoppedScene(t);
  agentWill(scene, { code: WEAKER, breaksOn: [1, 3] });
  assert.match((await goOn(scene)).text, /interrupted/);
  assert.equal(recordOf(scene).state, 'code');
  const again = await goOn(scene);
  assert.equal(again.isError, true);
  assert.match(again.text, /stopped/i);
  assert.equal(agentCalls(scene).length, 1);
  assert.match((await callBuild(scene)).text, /interrupted/);
  assert.equal(judged(scene).length, 4);
  await callBuild(scene);
  assert.equal(recordOf(scene).state, 'stopped');
  assert.equal(judged(scene).length, 6);
  await callBuild(scene);
  assert.equal(agentCalls(scene).length, 5);
  assert.equal(startedRounds(scene).length, 1);
});

test('the limit of five starts begins again with the new round', async (t) => {
  const scene = stoppedScene(t, { attempts: 1, starts: 5 });
  agentWill(scene, { breaksOn: 'every call' });
  await goOn(scene);
  for (let start = 2; start <= 5; start += 1) await callBuild(scene);
  assert.equal(agentCalls(scene).length, 5);
  const refused = await callBuild(scene);
  assert.equal(refused.isError, true);
  assert.match(refused.text, /user/);
  assert.equal(agentCalls(scene).length, 5);
});

test('while another task runs, nothing goes on and no new round is used up', async (t) => {
  const scene = stoppedScene(t, { attempts: 1 });
  const release = await claimTurn(repositoryOf(scene), 'other');
  t.after(release);
  const { text, isError } = await goOn(scene);
  assert.equal(isError, false);
  assert.match(text, /other is running now, so sum waits/);
  assert.equal(recordOf(scene).state, 'stopped');
  assert.equal(agentCalls(scene).length, 0);
  await release();
  await goOn(scene);
  assert.equal(judged(scene).length, 2);
  assert.equal(recordOf(scene).state, 'stopped');
});

test('older checks that cannot give a new round are told, before an agent is paid', async (t) => {
  const scene = stoppedScene(t);
  const before = recordOf(scene);
  installOlderChecks(scene);
  const { text } = await goOn(scene);
  assert.match(text, /update[\s\S]*checks|checks[\s\S]*update/i);
  assert.equal(agentCalls(scene).length, 0);
  const { state, starts, refused, problem } = recordOf(scene);
  assert.deepEqual([state, starts, refused], ['stopped', before.starts, before.refused]);
  assert.ok(problem.includes(REASON), 'The reason of the reviewer is lost');
  updateChecks(scene);
  await goOn(scene);
  assert.equal(agentCalls(scene).length, 3);
  assert.ok(agentCalls(scene)[0].text.includes(REASON));
});

const NO_ATTEMPT = /no attempt is left/i;

for (const attempts of [undefined, 2]) {
  const tries = attempts ?? 3;
  test(`each new round has exactly ${tries} tries, and every earlier record stays`, async (t) => {
    const scene = stoppedScene(t, { attempts });
    for (const round of [1, 2]) {
      const attemptsBefore = savedAttempts(scene);
      const logBefore = readFileSync(scene.memory('log.jsonl'), 'utf8');
      const { text } = await goOn(scene);
      assert.equal(judged(scene).length, tries * (round + 1), text);
      assert.equal(agentCalls(scene).length, tries * round);
      assert.equal(recordOf(scene).state, 'stopped');
      for (const words of HOW_TO_GO_ON) assert.match(text, words);
      const attemptsAfter = new Map(savedAttempts(scene));
      for (const [path, content] of attemptsBefore) assert.equal(attemptsAfter.get(path), content, path);
      assert.ok(readFileSync(scene.memory('log.jsonl'), 'utf8').startsWith(logBefore), 'The log was rewritten');
      assert.equal(startedRounds(scene).length, round);
      assert.equal(startedRounds(scene).at(-1).task, NAME);
      assertRefused(judgeByHand(scene), NO_ATTEMPT);
      assert.equal(judged(scene).length, tries * (round + 1));
    }
  });
}

test('a new round follows the number that is on main now', async (t) => {
  const scene = stoppedScene(t, { attempts: 1 });
  scene.commit('origin', { 'checks/settings.json': settingsFor(2) });
  await goOn(scene);
  assert.equal(judged(scene).length, 3);
  assertRefused(judgeByHand(scene), NO_ATTEMPT);
});

test('only the explicit choice gives a new round, and the refusal says how to go on', async (t) => {
  const scene = stoppedScene(t, { attempts: 1 });
  for (let run = 1; run <= 2; run += 1) {
    const refused = judgeByHand(scene);
    assertRefused(refused, NO_ATTEMPT);
    for (const words of HOW_TO_GO_ON) assert.match(refused.output, words);
  }
  await callBuild(scene);
  await callBuild(scene, { continue: false });
  assert.equal(agentCalls(scene).length, 0);
  assert.equal(judged(scene).length, 1);
  assert.equal(startedRounds(scene).length, 0);
  assertRefused(judgeByHand(scene), NO_ATTEMPT);
});

test('code that is good in the new round is checked, reviewed and published as before', async (t) => {
  const scene = installSkill(putOnGitHub(reviewScene(t, { attempts: 1 })));
  useUpAllTries(scene, { attempts: 1 });
  assert.deepEqual(agentRuns(scene), []);
  agentWill(scene, { code: GOOD });
  const { text, isError } = await goOn(scene);
  assert.equal(isError, false, text);
  assert.ok(text.includes(PULL_REQUEST), text);
  assert.equal(recordOf(scene).state, 'done');
  assert.equal(agentRuns(scene).length, 1);
  assert.equal(branchOnOrigin(scene, NAME), scene.git('sandbox', ['rev-parse', 'HEAD']));
});
