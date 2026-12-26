import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { GOOD, readLog, sceneWithChecks } from './gatekeeper-checks-scene.mjs';
import { assertRefused, TASK } from './gatekeeper-scene.mjs';

const BY_HAND = /stopped by hand/;

const signalBeforeRefusal = (signal) => `import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { basename } from 'node:path';
const send = () =>
  process.platform === 'win32'
    ? setImmediate(() => process.emit('${signal}', '${signal}'))
    : process.kill(process.pid, '${signal}');
if (basename(process.argv[1] ?? '') === 'judge.mjs') {
  const run = childProcess.execFileSync;
  childProcess.execFileSync = (program, args, options) => {
    if (program === 'git' && args[0] === 'rev-list') send();
    return run(program, args, options);
  };
  syncBuiltinESMExports();
}
`;

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  test(`gives the attempt back after ${signal} during a step that does not wait and then refuses`, (t) => {
    const scene = sceneWithChecks(t);
    scene.build(GOOD);
    scene.commit('sandbox', { 'second.mjs': 'export const second = 2;\n' });
    scene.write('signal.mjs', signalBeforeRefusal(signal));
    const NODE_OPTIONS = `${new Map(Object.entries(scene.env)).get('NODE_OPTIONS')} --import=${pathToFileURL(scene.at('signal.mjs')).href}`;
    assertRefused(scene.judge({ env: { NODE_OPTIONS } }), BY_HAND, 2);
    const [line, ...others] = readLog(scene);
    assert.deepEqual([line.result, line.step, others], ['not judged', 'shape', []]);
    assert.match(line.reason, BY_HAND);
    assert.equal(existsSync(scene.memory('attempts', TASK, '1.json')), false);
  });
}
