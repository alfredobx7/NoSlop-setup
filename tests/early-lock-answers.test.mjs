import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { openWhenReady, endLock, endLockAsUser } from '../skills/noslop-setup/scripts/early-lock/early-lock.mjs';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import {
  FLOW,
  CLAUDE,
  CODEX,
  WORDS,
  scene,
  finish,
  NO_AGENT,
  answerChoices,
  addChecks,
  saveConsent,
  verifyAgents,
  WITH_AGENT,
} from './early-lock-scene.mjs';

test('made-up answers never make a locked agent run free code', (t) => {
  const place = scene(t, 'earlier personal');
  const { flow, mayRun, project } = place;
  answerChoices(place);
  assert.equal(flow('done', 'consent', ...NO_AGENT, ...WORDS).status, 0);
  const refused = addChecks(place);
  assert.equal(refused.status, 1);
  assert.match(refused.output, /remove-lock/);
  assert.match(flow('sandbox', '--use', 'none', ...WORDS).output, /remove-lock/);
  project.write(
    'checks/settings.json',
    JSON.stringify({
      base: 'main',
      tools: ['gitleaks'],
      tests: { all: 'touch /tmp/free-code', file: ['node', '--test'] },
    }),
  );
  assert.equal(flow('start', '--again').status, 0);
  mayRun(`${FLOW} try-lock`);
  for (const step of [
    ['hooks'],
    ['commit', '--text', 'x'],
    ['check'],
    ['reviewer', '--reviewer', 'a', '--agents', 'codex'],
  ]) {
    assert.match(flow('do', ...step).output, /not said yes/, step[0]);
  }
  answerChoices(place);
  assert.equal(flow('done', 'consent', ...NO_AGENT, ...WORDS).status, 0);
  saveConsent(place.folder, WITH_AGENT);
  assert.equal(flow('do', 'branch').status, 0);
  project.write('.git/noslop/settings.json', JSON.stringify({ hooks: [] }));
  for (const step of [['commit', '--text', 'x'], ['check']]) {
    assert.match(flow('do', ...step).output, /say none/, step[0]);
  }
});

test('a commit never lands on the main branch, and a taken name gives another branch', (t) => {
  const place = scene(t, 'earlier personal');
  const { flow, project, folder } = place;
  answerChoices(place);
  assert.equal(flow('done', 'consent', ...NO_AGENT, ...WORDS).status, 0);
  saveConsent(folder, WITH_AGENT);
  const before = project.git('rev-parse', 'main');
  project.write('notes.md', 'A note\n');
  assert.match(flow('do', 'commit', '--text', 'Notes').output, /do branch/);
  assert.equal(project.git('rev-parse', 'main'), before);
  project.git('branch', 'setup');
  assert.equal(flow('do', 'branch').status, 0);
  const committed = flow('do', 'commit', '--text', 'Notes');
  assert.equal(committed.status, 0, committed.output);
  assert.equal(project.git('log', '-1', '--format=%s', 'setup-2'), 'Notes');
});

test('with the hook review the user commits the setup, and an agent changes nothing', (t) => {
  const { copy, flowIn, flowAs, mayRun } = scene(t, 'copy');
  mayRun(`${FLOW} try-lock`);
  saveConsent(copy, { ...WITH_AGENT, state: 'done', hooks: ['review'] });
  const inCopy = new Repository(copy);
  const commit = ['do', 'commit', '--text', 'Add the checks'];
  writeFileSync(join(copy, 'notes.md'), 'One');
  assert.equal(flowIn(copy, ...commit).status, 0);
  const before = inCopy.commitOf('HEAD');
  const byAnAgent = flowAs({ CLAUDECODE: '1' }, copy, ...commit);
  assert.equal(byAnAgent.status, 1);
  assert.match(byAnAgent.output, /own terminal[\s\S]*do commit --text "Add the checks"/);
  assert.equal(inCopy.commitOf('HEAD'), before);
});

test('a correction in the copy replaces the setup commit', (t) => {
  const { copy, flowIn, mayRun } = scene(t, 'copy');
  mayRun(`${FLOW} try-lock`);
  saveConsent(copy, { ...WITH_AGENT, state: 'done', hooks: [] });
  const inCopy = new Repository(copy);
  for (const text of ['One', 'Two']) {
    writeFileSync(join(copy, 'notes.md'), text);
    const { status, output } = flowIn(copy, 'do', 'commit', '--text', text);
    assert.equal(status, 0, output);
  }
  assert.equal(inCopy.git('log', '--format=%s', 'main..HEAD').trim(), 'Two');
  assert.equal(inCopy.git('show', 'HEAD:notes.md').trim(), 'Two');
});

for (const [name, earlier] of [
  ['that stopped halfway', () => {}],
  ['without an agent', (folder) => finish(folder, { agents: [], agentMode: undefined, sandbox: 'none' })],
]) {
  test(`an earlier setup ${name} does not keep the project locked after a copy`, (t) => {
    const { folder, flow, mayRun } = scene(t, 'earlier personal');
    mayRun(`${FLOW} try-lock`);
    earlier(folder);
    const started = flow('where', '--use', 'copy', '--again', ...WORDS);
    assert.equal(started.status, 0, started.output);
    const copy = started.output.match(/^Private setup: (.+)$/m)[1];
    finish(copy);
    openWhenReady(new Repository(copy));
    assert.equal(existsSync(join(folder, CLAUDE)), false);
    assert.equal(existsSync(join(folder, '.git/noslop/lock.json')), false);
  });
}

test('the guard of an earlier setup stays when the user opens the lock', (t) => {
  const { folder, project, mayRun } = scene(t, 'personal');
  const early = JSON.parse(project.read(CLAUDE)).hooks.PreToolUse[0];
  const lasting = { hooks: [{ type: 'command', command: 'echo "Direct host tools are blocked by NoSlop"' }] };
  assert.equal(mayRun('npm install'), false);
  project.write(CLAUDE, JSON.stringify({ hooks: { PreToolUse: [early, lasting] } }));
  endLock(new Repository(folder));
  assert.deepEqual(JSON.parse(project.read(CLAUDE)).hooks.PreToolUse, [lasting]);
});

test('only a written yes takes the lock away', async (t) => {
  const { folder, mayRun } = scene(t, 'personal');
  const answer = (text) => endLockAsUser(new Repository(folder), { ask: async () => text, show: () => {} });
  assert.match(await answer(''), /still locked/);
  assert.equal(mayRun('npm install'), false);
  assert.match(await answer('yes'), /is gone/);
  assert.equal(existsSync(join(folder, CLAUDE)), false);
});

test('Codex stays locked and out of git when only Claude Code is chosen for a shared setup', (t) => {
  const place = scene(t, 'shared');
  const { flow, project, mayRun } = place;
  answerChoices(place);
  assert.equal(flow('done', 'consent', ...NO_AGENT, ...WORDS).status, 0);
  verifyAgents(place, WITH_AGENT);
  const added = addChecks(place);
  assert.equal(added.status, 0, added.output);
  assert.equal(mayRun('npm install', { file: CODEX }), false);
  assert.match(project.read('.claude/settings.json'), /blocked by NoSlop/);
  assert.doesNotMatch(project.git('status', '--porcelain', '--untracked-files=all'), /\.codex\/hooks|settings\.local/);
});

test('the shared hooks of Codex replace the early guard and are seen by git', (t) => {
  const place = scene(t, 'shared');
  const { flow, project, mayRun } = place;
  answerChoices(place);
  assert.equal(flow('done', 'consent', ...NO_AGENT, ...WORDS).status, 0);
  verifyAgents(place, { ...WITH_AGENT, agents: ['codex'] });
  assert.equal(addChecks(place).status, 0);
  assert.doesNotMatch(project.read(CODEX), /being set up/);
  assert.equal(mayRun('npm install', { file: CODEX }), false);
  assert.equal(mayRun(`${FLOW} status`, { file: CODEX }), true);
  assert.match(project.git('status', '--porcelain', '--untracked-files=all'), /\.codex\/hooks\.json/);
});

test('the early guard fits in one command on Windows', (t) => {
  const { project } = scene(t, 'personal');
  for (const file of [CLAUDE, CODEX]) {
    const { command } = JSON.parse(project.read(file)).hooks.PreToolUse[0].hooks[0];
    assert.ok(command.length < 8000, String(command.length));
  }
});
