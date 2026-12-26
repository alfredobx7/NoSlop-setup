import assert from 'node:assert/strict';
import test from 'node:test';
import { changeSettings, sceneWithSettings } from './gatekeeper-checks-scene.mjs';
import { agentRuns, answer, REVIEWER, reviewScene, sbxRuns, useFakeReviewer } from './gatekeeper-reviewer-scene.mjs';
import { assertRefused } from './gatekeeper-scene.mjs';

const WRONG = [
  { name: 'not an object', reviewer: REVIEWER, words: /reviewer/ },
  { name: 'no sandbox', reviewer: {}, words: /sandbox/ },
  { name: 'a sandbox that is no name', reviewer: { sandbox: '-x' }, words: /sandbox/ },
  { name: 'limit 0', reviewer: { sandbox: REVIEWER, limit: 0 }, words: /limit/ },
  { name: 'limit 11', reviewer: { sandbox: REVIEWER, limit: 11 }, words: /limit/ },
  { name: 'limit as text', reviewer: { sandbox: REVIEWER, limit: '2' }, words: /limit/ },
  { name: 'minutes 0', reviewer: { sandbox: REVIEWER, minutes: 0 }, words: /minutes/ },
  { name: 'minutes 61', reviewer: { sandbox: REVIEWER, minutes: 61 }, words: /minutes/ },
  { name: 'half a minute', reviewer: { sandbox: REVIEWER, minutes: 1.5 }, words: /minutes/ },
  { name: 'a model that is an option', reviewer: { sandbox: REVIEWER, model: '--yolo' }, words: /model/ },
];

const SANDBOXES = [
  { name: 'the sandbox of the builder', reviewer: { sandbox: 'box' }, words: /\bbox\b/ },
  { name: 'a sandbox that is not there', reviewer: { sandbox: 'gone' }, words: /gone/ },
  {
    name: 'a sandbox that can write',
    entry: { mounts: ['/project:/run/sandbox/source'] },
    words: /change the project/,
  },
  { name: 'a sandbox of another project', entry: { workspaces: ['/elsewhere'] }, words: /not for this project/ },
  { name: 'a sandbox with another agent', entry: { agent: 'shell' }, words: /another agent/ },
  {
    name: 'a limit for codex',
    reviewer: { limit: 2 },
    entry: { agent: 'codex' },
    words: /codex[\s\S]*limit|limit[\s\S]*codex/i,
  },
];

test('refuses wrong settings of the reviewer before anything is fetched', async (t) => {
  const scene = useFakeReviewer(sceneWithSettings(t));
  scene.build();
  for (const { name, reviewer, words } of WRONG) {
    await t.test(name, () => {
      changeSettings(scene, { gatekeeper: { reviewer } });
      answer(scene);
      const run = scene.judge();
      assertRefused(run, words, 2);
      assert.match(run.output, /settings\.json/);
      assert.deepEqual(sbxRuns(scene), []);
    });
  }
});

for (const { name, reviewer, entry, words } of SANDBOXES) {
  test(`asks no reviewer in ${name}`, (t) => {
    const scene = reviewScene(t, { reviewer, entry });
    assertRefused(scene.judge(), words, 2);
    assert.deepEqual(agentRuns(scene), []);
  });
}
