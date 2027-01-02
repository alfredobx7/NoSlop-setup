import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Repository } from '../checks/git.mjs';
import { CODEX, install } from './installed-skill.mjs';
import { openLockAsUser } from './open-lock.mjs';
import { createProject } from './temporary-project.mjs';

export function draft(t, hosted = false, files = {}) {
  const home = mkdtempSync(join(tmpdir(), 'noslop-home-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const project = createProject(t);
  for (const [file, text] of Object.entries(files)) project.write(file, text);
  project.commit('Initial commit');
  const download = install(project, '--agents', 'codex');
  assert.equal(download.status, 0, download.output);
  const scripts = join(project.folder, CODEX, 'scripts');
  if (hosted) project.git('remote', 'add', 'origin', 'https://example.invalid/project');
  const run = (folder, script, ...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(scripts, script), ...args], {
      cwd: folder,
      encoding: 'utf8',
      env: { ...process.env, HOME: home, USERPROFILE: home },
    });
    openLockAsUser(project.folder);
    return { status, text: stdout + stderr };
  };
  const result = run(project.folder, 'flow.mjs', 'draft');
  assert.equal(result.status, 0, result.text);
  const folder = result.text.match(/^Private setup: (.+)$/m)?.[1];
  assert.ok(folder, result.text);
  const repo = new Repository(folder);
  const flow = (...args) => run(folder, 'flow.mjs', ...args);
  const done = (...args) => {
    const answer = flow('done', ...args);
    assert.equal(answer.status, 0, answer.text);
    return answer.text;
  };
  const file = join(repo.commonFolder, 'noslop', 'setup.json');
  const read = () => JSON.parse(readFileSync(file, 'utf8'));
  const save = (setup) => writeFileSync(file, JSON.stringify(setup));
  return { repo, folder, home, project, run, flow, done, read, save };
}
