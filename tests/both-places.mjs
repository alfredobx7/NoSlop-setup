import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openLockAsUser } from './open-lock.mjs';
import { createProject } from './temporary-project.mjs';

const SCRIPT = fileURLToPath(new URL('../skills/noslop-setup/scripts/flow.mjs', import.meta.url));
export const GIT_HOOKS = 'protect-main,review';
export const WORDS = ['--answer', 'My own words'];
export const FILE = '.git/noslop/setup.json';
export const setupIn = (folder) => JSON.parse(readFileSync(join(folder, FILE), 'utf8'));

export function bothPlaces(t, files = {}) {
  const home = mkdtempSync(join(tmpdir(), 'noslop-home-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const project = createProject(t, files);
  project.commit('Initial commit');
  const flowIn = (cwd, ...args) => {
    const env = { ...process.env, HOME: home, USERPROFILE: home };
    const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8', env });
    openLockAsUser(project.folder);
    return { status, output: `${stdout}${stderr}` };
  };
  const flow = (...args) => flowIn(project.folder, ...args);
  const copy = flow('where', '--use', 'both', ...WORDS).output.match(/^Private setup: (.+)$/m)[1];
  const answer = (...steps) => {
    assert.equal(flow('done', 'retell', '--text', 'A page').status, 0);
    for (const step of steps) assert.equal(flow('done', step, ...WORDS).status, 0);
  };
  const consent = (hooks) =>
    flow('done', 'consent', '--hooks', hooks, '--agents', 'none', '--sandbox', 'none', ...WORDS);
  return { project, folder: project.folder, copy, flow, flowIn, answer, consent };
}
