import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { endLock } from '../skills/noslop-setup/scripts/early-lock/early-lock.mjs';
import { saveSetup } from '../skills/noslop-setup/scripts/flow/record.mjs';
import { placeInUse, problemWithProject } from '../skills/noslop-setup/scripts/project-side/project-side.mjs';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { copyIn } from './earlier-place.mjs';
import { CLAUDE, CODEX, finished, scene, WORDS } from './early-lock-scene.mjs';
import { finishSetup, installRules, localPlace, ready } from './local-place-scene.mjs';
import { setupIn } from './setup-in.mjs';

const MCP = '.mcp.json';
const CODEX_CONFIG = '.codex/config.toml';

function shareInGit({ project }, files) {
  for (const [file, text] of Object.entries(files)) {
    project.write(file, text);
    project.git('add', '--force', '--', file);
  }
  project.git('commit', '--quiet', '-m', 'Share the settings of the agents');
}

test('a setup where the user opened the lock is ready only when the project is guarded', async (t) => {
  const box = localPlace(t, 'personal');
  endLock(new Repository(box.folder));
  box.upToSandboxes();
  await box.proveBoxes();
  await installRules(box);
  const report = await finishSetup(box);
  assert.equal(report.status, 0, report.output);
  assert.equal(box.mayRun('npm install left-pad'), false);
  assert.equal(existsSync(join(box.folder, MCP)), true);
  assert.equal(box.inCopy('status').status, 0);
  rmSync(join(box.folder, CLAUDE));
  assert.match(problemWithProject(setupIn(box.copy.folder)), /not guarded/);
  const again = box.inCopy('status');
  assert.equal(again.status, 0, again.output);
  assert.equal(box.mayRun('npm install left-pad'), false);
});

test('a setup that the project no longer uses is not called ready', async (t) => {
  const { flow, inCopy } = await ready(t, 'personal');
  assert.equal(flow('where', '--use', 'personal', '--again', ...WORDS).status, 0);
  const { status, output } = inCopy('status');
  assert.equal(status, 1);
  assert.match(output, /uses another setup now/);
});

test('another server with our name is told at the consent, not after the whole setup', (t) => {
  const box = localPlace(t, 'personal');
  box.project.write(MCP, JSON.stringify({ mcpServers: { noslop: { command: 'other' } } }));
  box.answerQuestions();
  const { status, output } = box.consent();
  assert.equal(status, 1);
  assert.match(output, /another server with the name noslop/);
});

test('a guard that the project later shares in git is never called ready', async (t) => {
  const box = await ready(t, 'personal');
  assert.equal(box.inCopy('status').status, 0);
  shareInGit(box, { [CLAUDE]: '{}\n' });
  const { status, output } = box.inCopy('status');
  assert.equal(status, 1);
  assert.match(output, /settings\.local\.json is in git/);
  assert.equal(box.project.read(CLAUDE), '{}\n');
});

test('the early lock stays when the project shares the guard before the setup is ready', async (t) => {
  const box = localPlace(t, 'personal');
  box.answerQuestions();
  assert.equal(box.consent('codex').status, 0);
  box.done('branch');
  box.done('reviewer', '--reviewer', 'review-box', ...WORDS);
  await box.proveBoxes();
  await installRules(box);
  shareInGit(box, { [CODEX]: box.project.read(CODEX), [CODEX_CONFIG]: 'model = "mine"\n' });
  const setup = finished(setupIn(box.copy.folder), { agents: ['codex'] });
  saveSetup(new Repository(box.copy.folder), setup);
  const { status, output } = box.inCopy('status');
  assert.equal(status, 1);
  assert.match(output, /is in git/);
  assert.equal(existsSync(join(box.folder, '.git/noslop/lock.json')), true);
  assert.equal(box.mayRun('npm install left-pad'), false);
});

test('a new description after an earlier setup in both places is the one that the project uses', (t) => {
  const { folder, flow } = scene(t, 'earlier both');
  assert.equal(flow('where', '--use', 'personal', '--again', ...WORDS).status, 0);
  const next = copyIn(flow('draft').output);
  assert.equal(placeInUse(new Repository(folder)).copy, next);
  assert.equal(JSON.parse(readFileSync(join(folder, '.git/noslop/lock.json'), 'utf8')).waitsForProject, false);
});

test('a damaged place stops the setup until the user starts over', (t) => {
  const { project, flow } = scene(t, 'personal');
  project.write('.git/noslop/place.json', '{');
  for (const step of [['status'], ['start'], ['draft']]) assert.match(flow(...step).output, /damaged/, step[0]);
  assert.equal(flow('where', '--use', 'personal', '--again', ...WORDS).status, 0);
});
