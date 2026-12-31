import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { changeSettings, sceneWithSettings } from './gatekeeper-checks-scene.mjs';
import {
  askedIn,
  NO_TOKENS,
  RESERVE,
  REVIEWER,
  reserveScene,
  sandboxEntry,
  answer,
} from './gatekeeper-reviewer-scene.mjs';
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

const STOP_DURING_THE_REVIEW = `import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { basename } from 'node:path';
if (basename(process.argv[1] ?? '') === 'judge.mjs') {
  const start = childProcess.spawn;
  childProcess.spawn = (program, args, options) => {
    if (args.includes('claude')) setImmediate(() => process.emit('SIGINT', 'SIGINT'));
    return start(program, args, options);
  };
  syncBuiltinESMExports();
}
`;

test('the reserve is not asked when a person stops the review by hand', (t) => {
  const scene = reserveScene(t, NO_TOKENS);
  scene.write('stop.mjs', STOP_DURING_THE_REVIEW);
  const before = new Map(Object.entries(scene.env)).get('NODE_OPTIONS');
  const NODE_OPTIONS = `${before} --import=${pathToFileURL(scene.at('stop.mjs')).href}`;
  const { status, output } = scene.judge({ env: { NODE_OPTIONS } });
  assert.equal(status, 2, output);
  assert.match(output, /stopped by hand/);
  assert.ok(!output.includes(RESERVE), output);
  assert.ok(!askedIn(scene).includes(RESERVE));
});

test('a reserve with codex and a limit is named, and the reviewer is not blamed', (t) => {
  const scene = reserveScene(t, NO_TOKENS, { reserve: { limit: 1 } });
  answer(scene, { only: { [REVIEWER]: NO_TOKENS }, others: [sandboxEntry(scene, RESERVE, { agent: 'codex' })] });
  const { status, output } = scene.judge();
  assert.equal(status, 2, output);
  assert.match(output, new RegExp(`codex in the sandbox "${RESERVE}" cannot use "limit"`));
  assert.doesNotMatch(output, /No reviewer was asked|of the "reviewer"/);
  assert.match(output, /usage limit/);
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
