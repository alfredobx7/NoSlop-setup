import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { endLock } from '../skills/noslop-setup/scripts/early-lock/early-lock.mjs';
import { closeWriting, MOST_MINUTES, openAsUser } from '../skills/noslop-setup/scripts/early-lock/opening.mjs';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { CLAUDE, CODEX, FLOW, scene } from './early-lock-scene.mjs';
import { ready } from './local-place-scene.mjs';

const MINUTE = 60_000;
const openedFile = (folder) => join(folder, '.git', 'noslop', 'opened.json');
const person = (answer) => ({ ask: async () => answer, show: () => {} });
const openFor = (folder) => openAsUser(new Repository(folder), person('yes'));
const writes = ({ mayRun }, path, tool = 'Write') => mayRun('', { tool, input: { file_path: path } });

const AROUND = [
  'mv .git/hooks/pre-push .git/hooks/pre-push.old',
  'git commit -m "Base files"',
  'git push -u origin project-base',
  'npm install',
  `${FLOW} unlock`,
  `${FLOW} remove-lock`,
];

test('an opened lock lets the agent write code, and nothing else', async (t) => {
  const place = scene(t, 'personal');
  assert.equal(writes(place, 'src/game.ts'), false);
  assert.match(await openFor(place.folder), /30 minutes/);
  for (const path of ['src/game.ts', 'package.json', '.gitignore', 'src/hooks/use-score.ts']) {
    assert.equal(writes(place, path), true, path);
  }
  assert.equal(writes(place, 'src/game.ts', 'Edit'), true);
  for (const command of AROUND) assert.equal(place.mayRun(command), false, command);
  assert.equal(existsSync(join(place.folder, CLAUDE)), true);
  assert.equal(existsSync(join(place.folder, CODEX)), true);
});

test('every step of a setup in the project itself comes before an opening', async (t) => {
  const place = scene(t, 'shared');
  await assert.rejects(openFor(place.folder), /Finish the setup first/);
  assert.equal(writes(place, 'src/game.ts'), false);
});

test('the steps never run in the project when the environment is kept in a copy', async (t) => {
  const place = scene(t, 'personal');
  place.mayRun(`${FLOW} try-lock`);
  for (const step of [
    ['do', 'branch'],
    ['done', 'retell', '--text', 'A game'],
  ]) {
    const { status, output } = place.flow(...step);
    assert.equal(status, 1);
    assert.match(output, /is kept in/);
  }
});

test("the folder of the project's own git hooks stays closed", async (t) => {
  const place = scene(t, 'personal');
  new Repository(place.folder).git('config', 'core.hooksPath', 'githooks');
  mkdirSync(join(place.folder, 'githooks'));
  await openFor(place.folder);
  assert.equal(writes(place, 'githooks/post-checkout'), false);
  assert.equal(writes(place, 'src/game.ts'), true);
});

test('a lock that was taken away leaves no opening for the next setup', async (t) => {
  const place = scene(t, 'personal');
  await openFor(place.folder);
  endLock(new Repository(place.folder));
  assert.equal(existsSync(openedFile(place.folder)), false);
});

test('a lock from an earlier version is never said to be open', async (t) => {
  const place = scene(t, 'personal');
  const file = join(place.folder, CLAUDE);
  for (const name of [file, join(place.folder, CODEX)]) {
    writeFileSync(name, readFileSync(name, 'utf8').replaceAll('may-write-code', 'unknown'));
  }
  await assert.rejects(openFor(place.folder), /earlier version/);
});

const KEPT = [
  '.git/hooks/pre-push',
  '.git/noslop/opened.json',
  '.GIT/hooks/pre-push',
  '.claude/settings.local.json',
  '.codex/hooks.json',
  '.mcp.json',
  '.github/workflows/check.yml',
  'checks/check.mjs',
  'Checks/check.mjs',
  'node_modules/vite/index.js',
  'AGENTS.md',
  'deep/CLAUDE.md',
  'AGENTS.markdown',
  '.env',
  'keys/server.pem',
  '../outside.ts',
  'src/../.git/config',
  'src/game.ts:stream',
  'src/game.ts.',
  'GIT~1/hooks/pre-push',
  'node.cmd',
  'tools/git.BAT',
  'node.exe',
  'node.js',
  'src/a\u0085.ts',
  'src/a\u00a0.ts',
];

test('an opened lock never reaches the guards, the secrets or another folder', async (t) => {
  const place = scene(t, 'personal');
  await openFor(place.folder);
  for (const path of KEPT) assert.equal(writes(place, path), false, path);
  symlinkSync(join(place.folder, '.git'), join(place.folder, 'linked'), 'junction');
  assert.equal(writes(place, 'linked/hooks/pre-push'), false);
});

test('Codex can write with a patch only when every file in it may be written', async (t) => {
  const place = scene(t, 'personal');
  await openFor(place.folder);
  const patch = (...files) => ({
    file: CODEX,
    tool: 'apply_patch',
    input: {
      command: ['*** Begin Patch', ...files.map((file) => `*** Add File: ${file}\n+x`), '*** End Patch'].join('\n'),
    },
  });
  assert.equal(place.mayRun('', patch('src/a.ts', 'src/b.ts')), true);
  assert.equal(place.mayRun('', patch('src/a.ts', '.git/hooks/pre-push')), false);
  assert.equal(place.mayRun('', patch()), false);
  for (const hidden of ['\u0085', '\u00a0', '\u2028', '\t', ' ']) {
    const text = [
      '*** Begin Patch',
      '*** Add File: src/a.ts',
      '+x',
      `${hidden}*** Add File: .git/hooks/pre-push`,
      '+x',
    ];
    const input = { command: [...text, '*** End Patch'].join('\n') };
    assert.equal(place.mayRun('', { file: CODEX, tool: 'apply_patch', input }), false, JSON.stringify(hidden));
  }
  assert.equal(place.mayRun('', patch('src/a.ts\u0085')), false);
  const other = ['*** Begin Patch', ' *** Environment ID: other', '*** Add File: src/b.ts', '+b', '*** End Patch'];
  assert.equal(place.mayRun('', { file: CODEX, tool: 'apply_patch', input: { command: other.join('\n') } }), false);
  const change = ['*** Begin Patch', '*** Update File: src/a.ts', '@@', ' /*** Sum', '-a', '+b', '*** End Patch'];
  const input = { command: change.join('\n') };
  assert.equal(place.mayRun('', { file: CODEX, tool: 'apply_patch', input }), true);
});

test('the lock closes by itself, and no longer time can be given', async (t) => {
  const place = scene(t, 'personal');
  await openFor(place.folder);
  const opened = JSON.parse(readFileSync(openedFile(place.folder), 'utf8'));
  const openUntil = (until) => writeFileSync(openedFile(place.folder), JSON.stringify({ ...opened, until }));
  openUntil(Date.now() + MINUTE);
  assert.equal(writes(place, 'src/game.ts'), true);
  openUntil(Date.now() - 1);
  assert.equal(writes(place, 'src/game.ts'), false);
  openUntil(Date.now() + (MOST_MINUTES + 5) * MINUTE);
  assert.equal(writes(place, 'src/game.ts'), false);
  writeFileSync(openedFile(place.folder), 'broken');
  assert.equal(writes(place, 'src/game.ts'), false);
});

test('the lock can be closed at once, and what was written stays', async (t) => {
  const place = scene(t, 'personal');
  await openFor(place.folder);
  mkdirSync(join(place.folder, 'src'));
  writeFileSync(join(place.folder, 'src', 'game.ts'), 'export {};\n');
  const closed = place.flow('lock');
  assert.equal(closed.status, 0, closed.output);
  assert.equal(writes(place, 'src/game.ts'), false);
  assert.equal(existsSync(join(place.folder, 'src', 'game.ts')), true);
  assert.match(closeWriting(new Repository(place.folder)), /already closed/);
});

test('only a person who writes yes opens the lock', async (t) => {
  const place = scene(t, 'personal');
  assert.match(await openAsUser(new Repository(place.folder), person('')), /still locked/);
  assert.equal(writes(place, 'src/game.ts'), false);
  assert.match(place.flow('unlock').output, /only a person/);
});

test('a finished setup is opened in the same narrow way', async (t) => {
  const box = await ready(t, 'personal');
  assert.equal(writes(box, 'src/game.ts'), false);
  await openFor(box.folder);
  assert.equal(writes(box, 'src/game.ts'), true);
  for (const command of AROUND) assert.equal(box.mayRun(command), false, command);
});

test('a project without a guard has nothing to open', async (t) => {
  const box = await ready(t, 'copy');
  await assert.rejects(openFor(box.folder), /No agent is locked/);
  await assert.rejects(openFor(box.copy.folder), /No agent is locked/);
});
