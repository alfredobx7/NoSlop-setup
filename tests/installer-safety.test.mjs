import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  CLAUDE,
  CODEX,
  GUIDE,
  LIST,
  UPDATE,
  copies,
  createInstalled,
  install,
  isThere,
  pretendOlder,
} from './installed-skill.mjs';
import { createProject } from './temporary-project.mjs';

test('saves an exact copy of a file that is not UTF-8', (t) => {
  const project = createInstalled(t);
  const bytes = Buffer.from([0x61, 0xe5, 0xe4, 0xf6, 0x0d, 0x0a, 0x00]);
  project.write(GUIDE, bytes);
  assert.equal(install(project, '--replace').status, 0);
  const copy = copies(project).find((file) => file.endsWith(`yours/${GUIDE}`));
  assert.deepEqual(readFileSync(join(project.folder, '.checks/updates', copy)), bytes);
});

test('stops before any change when a folder is where a file is needed', (t) => {
  const project = createInstalled(t);
  pretendOlder(project, UPDATE);
  rmSync(join(project.folder, GUIDE));
  mkdirSync(join(project.folder, GUIDE));
  const { status, output } = install(project, '--replace');
  assert.equal(status, 1);
  assert.match(output, /Nothing was changed/);
  assert.equal(project.read(UPDATE), 'an older version\n');
});

test('shows a skill folder that is linked to the folder of the other agent only once', (t) => {
  const project = createInstalled(t);
  mkdirSync(join(project.folder, '.agents/skills'), { recursive: true });
  symlinkSync(join(project.folder, CLAUDE), join(project.folder, CODEX), 'junction');
  project.write(GUIDE, 'my own guide\n');
  const { output } = install(project, '--replace');
  assert.equal(output.match(/ {4}SKILL\.md/g).length, 1);
  assert.equal(copies(project).filter((file) => file.endsWith('SKILL.md')).length, 1);
});

test('removes a file that is not used any more only when the user has not changed it', (t) => {
  const project = createInstalled(t);
  const hash = project.fingerprintOf('old\n');
  project.write(LIST, `${project.read(LIST)}${hash}  scripts/gone.mjs\n${hash}  scripts/mine.mjs\n`);
  project.write(`${CLAUDE}/scripts/gone.mjs`, 'old\n');
  project.write(`${CLAUDE}/scripts/mine.mjs`, 'old, and changed by me\n');
  project.write(`${CLAUDE}/scripts/own.mjs`, 'never ours\n');
  assert.match(install(project).output, /not used any more[\s\S]*scripts\/gone\.mjs/);
  assert.ok(isThere(project, `${CLAUDE}/scripts/gone.mjs`));
  install(project, '--keep');
  assert.equal(isThere(project, `${CLAUDE}/scripts/gone.mjs`), false);
  assert.ok(isThere(project, `${CLAUDE}/scripts/mine.mjs`));
  assert.equal(project.read(`${CLAUDE}/scripts/own.mjs`), 'never ours\n');
});

test('never touches a file outside the skill, whatever the list says', (t) => {
  const project = createInstalled(t);
  project.write('keep.txt', 'old\n');
  const hash = project.fingerprintOf('old\n');
  const print = project.fingerprintOf(project.read(UPDATE));
  project.write(LIST, `${project.read(LIST)}${print}  references//update.md\n`);
  const names = ['../../../keep.txt', join(project.folder, 'keep.txt'), '..\\..\\..\\keep.txt'];
  project.write(LIST, `${project.read(LIST)}${names.map((name) => `${hash}  ${name}\n`).join('')}`);
  install(project, '--replace');
  assert.equal(project.read('keep.txt'), 'old\n');
  assert.ok(isThere(project, UPDATE));
});

test('keeps a file that the user has deleted deleted', (t) => {
  const project = createInstalled(t);
  rmSync(join(project.folder, UPDATE));
  install(project, '--keep');
  assert.equal(isThere(project, UPDATE), false);
  install(project, '--replace');
  assert.ok(isThere(project, UPDATE));
});

test('sees no change when git has only changed the line endings', (t) => {
  const project = createInstalled(t);
  project.write(GUIDE, project.read(GUIDE).replaceAll('\n', '\r\n'));
  assert.match(install(project).output, /up to date/);
});

test('knows an unchanged file of an installation that is older than the fingerprints', (t) => {
  const project = createProject(t);
  const older = readFileSync(new URL('fixtures/page-before-the-split.js', import.meta.url), 'utf8');
  const file = `${CLAUDE}/templates/shared/checks/log-page/page.js`;
  project.write(file, older);
  project.write(GUIDE, 'my own guide\n');
  const { output } = install(project);
  assert.match(output, /you changed[\s\S]*SKILL\.md/);
  assert.match(output, /not used any more[\s\S]*log-page\/page\.js/);
  install(project, '--keep');
  assert.equal(isThere(project, file), false);
  assert.equal(project.read(GUIDE), 'my own guide\n');
});
