import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { activeCopy } from './active-copy-fixture.mjs';
import { RULE, SETTINGS, prepare, approve, inCopy, assertUnchanged } from './change-rules-fixture.mjs';

test('the agent prepares a change, and nothing happens before the user approves it', async (t) => {
  const box = activeCopy(t);
  const { isError, text } = await prepare(box, { files: [RULE] });
  assert.equal(isError, false, text);
  assert.match(text, /Nothing is changed yet[\s\S]*approve-rules\.mjs" change/);
  assertUnchanged(box);
});

test('without a yes the rules are the same', async (t) => {
  const box = activeCopy(t);
  await prepare(box, { files: [RULE] });
  await assert.rejects(approve(box, { answer: '' }), /Nothing was approved/);
  assertUnchanged(box);
});

test('a saved proposal is checked again when the user approves it', async (t) => {
  const box = activeCopy(t);
  await prepare(box, { files: [RULE] });
  const files = [{ path: '.claude/settings.local.json', text: '{"disableAllHooks":true}' }];
  writeFileSync(join(box.repo.commonFolder, 'noslop', 'rules', 'change.json'), JSON.stringify({ reason: 'x', files }));
  await assert.rejects(approve(box), /lock of the agent/);
  assertUnchanged(box);
});

for (const [what, path, text, problem] of [
  ['code of the project', 'src/game.js', 'x', /code of the project/],
  ['a list of packages', 'package.json', '{}', /list of packages/],
  ['a file outside the copy', '../outside.toml', 'x', /not safe/],
  ['a file of git', '.git/config', 'x', /not safe/],
  ['a rule in other letters', 'CHECKS/settings.json', '{}', /programs that judge/],
  ['a file of the project', '.editorconfig', 'x', /already use this name/],
  ['the lock of the agent', '.claude/settings.local.json', '{"disableAllHooks":true}', /lock of the agent/],
  ['the lock in other letters', '.Claude/Settings.json', '{}', /lock of the agent/],
  ['a program that judges', 'checks/gatekeeper/judge.mjs', 'process.exit(0);', /programs that judge/],
  ['the list of installed files', 'checks/noslop-files.txt', 'kept', /programs that judge/],
  ['a new program', 'checks/gatekeeper/x.mjs', 'x', /programs that judge/],
  ['the skill', '.claude/skills/noslop-setup/scripts/flow.mjs', 'x', /programs that judge/],
  ['a lint rule of the skill', 'checks/rules/no-comments-javascript.yml', 'id: x', /comes with the skill/],
  ['a rule that is not there', '.nothing', null, /not a rule/],
]) {
  test(`${what} is refused`, async (t) => {
    const box = activeCopy(t, { '.editorconfig': 'root = true\n' });
    const answer = await prepare(box, { files: [{ path, text }] });
    assert.equal(answer.isError, true);
    assert.match(answer.text, problem);
    await assert.rejects(approve(box), /no proposal/);
  });
}

test('the reviewer and the sandbox are not changed here', async (t) => {
  const box = activeCopy(t);
  const settings = JSON.parse(readFileSync(inCopy(box, SETTINGS), 'utf8'));
  const text = JSON.stringify({ ...settings, gatekeeper: { reviewer: { sandbox: 'other' } } });
  const answer = await prepare(box, { files: [{ path: SETTINGS, text }] });
  assert.match(answer.text, /gatekeeper[\s\S]*draft --from/);
});

test('a project without a copy changes its rules in a pull request', async (t) => {
  const box = activeCopy(t);
  const answer = await prepare({ repo: new Repository(box.project.folder) }, { files: [RULE] });
  assert.equal(answer.isError, true);
  assert.match(answer.text, /pull request/);
});

test('the command refuses to start without a person in a terminal', async (t) => {
  const box = activeCopy(t);
  await prepare(box, { files: [RULE] });
  const command = fileURLToPath(new URL('../skills/noslop-setup/scripts/approve-rules.mjs', import.meta.url));
  const { status, stderr } = spawnSync(process.execPath, [command, 'change'], {
    cwd: box.folder,
    input: 'yes\n',
    encoding: 'utf8',
  });
  assert.equal(status, 2, stderr);
  assert.match(stderr, /only a person/);
  assertUnchanged(box);
});
