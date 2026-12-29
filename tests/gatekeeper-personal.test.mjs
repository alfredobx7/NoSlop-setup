import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  changeSettings,
  checkedCommits,
  dockerCalls,
  GOOD,
  GREEN,
  sceneWithChecks,
} from './gatekeeper-checks-scene.mjs';
import { answer, APPROVE, agentRuns, REVIEWER, reviewScene } from './gatekeeper-reviewer-scene.mjs';
import { assertRefused } from './gatekeeper-scene.mjs';

const PERSONAL = 'project/.git/noslop/settings.json';
const DOCKER = { program: 'docker', image: 'node:22-slim' };

test('the gatekeeper uses a sandbox that only this computer knows about', (t) => {
  const scene = sceneWithChecks(t, { sandbox: undefined });
  scene.build(GOOD);
  scene.write(PERSONAL, JSON.stringify({ sandbox: DOCKER }));
  assertRefused(scene.judge(), GREEN, 2);
  assert.ok(dockerCalls(scene).length > 0);
});

test('the gatekeeper asks a reviewer that only this computer knows about', (t) => {
  const scene = reviewScene(t);
  changeSettings(scene, { gatekeeper: undefined });
  scene.write(PERSONAL, JSON.stringify({ gatekeeper: { reviewer: { sandbox: REVIEWER } } }));
  scene.build(GOOD);
  answer(scene, { say: APPROVE });
  const { status, output } = scene.judge();
  assert.equal(status, 0, output);
  assert.equal(agentRuns(scene).length, 1);
});

test('the gatekeeper stops when the personal choices are damaged', (t) => {
  const scene = sceneWithChecks(t);
  scene.build(GOOD);
  scene.write(PERSONAL, '{');
  assertRefused(scene.judge(), /noslop\/settings\.json in the git folder[\s\S]*corrects it on this computer/, 2);
  assert.equal(dockerCalls(scene).length, 0);
});

test('the gatekeeper runs nothing when the checks of the commit do not know about personal choices', (t) => {
  const scene = sceneWithChecks(t, { sandbox: undefined });
  const reader = 'checks/settings-for.mjs';
  const olderReader = readFileSync(scene.at('origin', reader), 'utf8')
    .replace(/^import .*personal-settings.*\n/m, '')
    .replaceAll('settingsWithPersonal(repository, ', 'readSettings(');
  scene.commit('origin', { [reader]: olderReader, 'checks/personal-settings.mjs': null });
  scene.git('sandbox', ['fetch', '--quiet']);
  scene.build(GOOD);
  scene.write(PERSONAL, JSON.stringify({ sandbox: DOCKER }));
  assertRefused(scene.judge(), /older than personal choices/, 2);
  assert.deepEqual(checkedCommits(scene), []);
});
