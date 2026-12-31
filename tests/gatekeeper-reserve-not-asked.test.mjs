import assert from 'node:assert/strict';
import test from 'node:test';
import { changeSettings, sceneWithSettings } from './gatekeeper-checks-scene.mjs';
import { askedIn, RESERVE, REVIEWER, reserveScene } from './gatekeeper-reviewer-scene.mjs';
import { assertRefused } from './gatekeeper-scene.mjs';

const FIX = 'The total is wrong.\nVERDICT {word} fix\n';

test('the reserve is never asked when the reviewer has given an answer', async (t) => {
  for (const { name, first, code } of [
    { name: 'a no', first: { say: FIX }, code: 1 },
    { name: 'a no before it broke', first: { say: FIX, exit: 1 }, code: 2 },
    { name: 'a no with more words before it broke', first: { say: `${FIX}Out of tokens.\n`, exit: 1 }, code: 2 },
    { name: 'an unclear answer', first: { say: 'It looks bad.\n' }, code: 2 },
  ]) {
    await t.test(name, (t) => {
      const scene = reserveScene(t, first);
      assertRefused(scene.judge(), /./, code);
      assert.deepEqual(askedIn(scene), [REVIEWER]);
    });
  }
});

test('refuses wrong settings of the reserve', async (t) => {
  const scene = sceneWithSettings(t);
  scene.build();
  for (const { name, reserve, words } of [
    { name: 'the same sandbox', reserve: { sandbox: REVIEWER.toUpperCase() }, words: /another sandbox/ },
    { name: 'no sandbox', reserve: {}, words: /reserve[\s\S]*sandbox/ },
    { name: 'null', reserve: null, words: /reserve[\s\S]*sandbox/ },
    { name: 'a wrong limit', reserve: { sandbox: RESERVE, limit: 0 }, words: /reserve[\s\S]*limit/ },
    { name: 'a reserve of its own', reserve: { sandbox: RESERVE, reserve: { sandbox: 'third' } }, words: /only one/ },
  ]) {
    await t.test(name, () => {
      changeSettings(scene, { gatekeeper: { reviewer: { sandbox: REVIEWER, reserve } } });
      assertRefused(scene.judge(), words, 2);
    });
  }
});
