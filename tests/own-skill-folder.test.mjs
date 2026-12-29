import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Repository } from '../checks/git.mjs';
import { CLAUDE, CODEX, install } from './installed-skill.mjs';
import { createProject } from './temporary-project.mjs';

function downloaded(t, agents) {
  const home = mkdtempSync(join(tmpdir(), 'noslop-home-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const project = createProject(t);
  project.commit('Start');
  const { status, output } = install(project, '--agents', agents);
  assert.equal(status, 0, output);
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  const script = (skill, name, ...args) => {
    const file = join(project.folder, skill, 'scripts', name);
    const answer = spawnSync(process.execPath, [file, ...args], { cwd: project.folder, encoding: 'utf8', env });
    return { status: answer.status, output: `${answer.stdout}${answer.stderr}` };
  };
  return { project, script };
}

for (const [agents, skill] of [
  ['claude', CLAUDE],
  ['codex', CODEX],
  ['claude,codex', CODEX],
]) {
  test(`the skill downloaded for ${agents} does not stop its own private setup`, (t) => {
    const { project, script } = downloaded(t, agents);
    const { status, output } = script(skill, 'flow.mjs', 'draft');
    assert.equal(status, 0, output);
    const folder = output.match(/^Private setup: (.+)$/m)[1];
    assert.deepEqual(new Repository(folder).filesNow(), project.git('ls-files').split('\n').filter(Boolean));
  });
}

test('a newer version of a skill that is committed does not stop the setup either', (t) => {
  const { project, script } = downloaded(t, 'codex');
  project.commit('Keep the skill');
  project.write(`${CODEX}/SKILL.md`, 'A newer version\n');
  const { status, output } = script(CODEX, 'flow.mjs', 'draft');
  assert.equal(status, 0, output);
});

for (const file of [
  'my work.txt',
  'src/räkna.js',
  '.agents/skills/my-own/SKILL.md',
  '.agents/skills/noslop-setup-2/a.md',
]) {
  test(`unsaved work in ${file} still stops the setup, and is named`, (t) => {
    const { project, script } = downloaded(t, 'codex');
    project.write(file, 'work\n');
    const { status, output } = script(CODEX, 'flow.mjs', 'draft');
    assert.equal(status, 1);
    assert.ok(output.includes(file), output);
    assert.doesNotMatch(output, /noslop-setup\/SKILL\.md/);
  });
}

test('the look at the project counts only the work of the user', (t) => {
  const { project, script } = downloaded(t, 'claude,codex');
  assert.match(script(CODEX, 'look-at-project.mjs').output, /, 0 uncommitted files$/m);
  project.write('notes.txt', 'work\n');
  assert.match(script(CODEX, 'look-at-project.mjs').output, /, 1 uncommitted file: notes\.txt\. Ask the user/);
});

test('a check of one exact commit allows the downloaded skill, and nothing else that differs', (t) => {
  const { project } = downloaded(t, 'claude,codex');
  const repository = new Repository(project.folder);
  assert.equal(repository.isClean(), true);
  project.write('notes.txt', 'work\n');
  assert.equal(repository.isClean(), false);
  project.commit('Keep everything');
  assert.equal(repository.isClean(), true);
  project.write(`${CODEX}/SKILL.md`, 'Changed\n');
  assert.equal(repository.isClean(), false);
});

test('a full check names the files that are in the way', (t) => {
  const { project } = downloaded(t, 'codex');
  project.write('notes.txt', 'work\n');
  const { status, output } = project.runCheck('check.mjs', {});
  assert.equal(status, 1);
  assert.match(output, /notes\.txt/);
  assert.doesNotMatch(output, /SKILL\.md/);
});
