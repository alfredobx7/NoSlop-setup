import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { docker } from '../skills/noslop-setup/templates/shared/checks/environment/sandbox/running/kinds/docker.mjs';
import { runningRows } from '../skills/noslop-setup/templates/shared/checks/environment/sandbox/running/running-rows.mjs';
import { createWithFiles, openEnvironment, useVariables } from './environment-dashboard.mjs';

const NOT_RUNNING = 'Installed, but not running. Start it to see its sandboxes';
const FAKE = `const [program] = process.argv.slice(2);
if (program === process.env.FAILING_PROGRAM) {
  process.stderr.write(process.env.FAILING_TEXT);
  process.exitCode = 1;
} else process.stdout.write(program === 'docker' ? '' : '[]');
`;

function fakePrograms(t) {
  const folder = fs.mkdtempSync(join(tmpdir(), 'noslop-off-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const script = join(folder, 'fake.mjs');
  fs.writeFileSync(script, FAKE);
  for (const name of ['sbx', 'docker', 'podman']) {
    fs.writeFileSync(join(folder, name), `#!/bin/sh\nexec "${process.execPath}" "${script}" ${name} "$@"\n`);
    fs.writeFileSync(join(folder, `${name}.cmd`), `@"${process.execPath}" "${script}" ${name} %*\r\n`);
    fs.chmodSync(join(folder, name), 0o755);
  }
  return folder;
}

async function summaryWhenFailing(t, program, errorText) {
  const path = `${fakePrograms(t)}${delimiter}${process.env.PATH}`;
  useVariables(t, { PATH: path, NODE_NO_WARNINGS: '1', FAILING_PROGRAM: program, FAILING_TEXT: errorText });
  const { inGroup } = await openEnvironment(t, createWithFiles(t));
  const [row, ...more] = inGroup('Sandboxes on this computer');
  assert.deepEqual(more, []);
  return row.summary;
}

const UNREACHABLE = [
  ['docker', 'failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine'],
  ['docker', 'Cannot connect to the Docker daemon at unix:///var/run/docker.sock.'],
  ['docker', 'error during connect: this error may indicate that the docker daemon is not running'],
  ['podman', 'Cannot connect to Podman. Please verify your connection to the Linux system'],
  ['podman', 'Error: unable to connect to Podman socket'],
];

for (const [program, errorText] of UNREACHABLE) {
  test(`${program} that says "${errorText.slice(0, 30)}" is shown as not running`, async (t) => {
    assert.equal(await summaryWhenFailing(t, program, errorText), NOT_RUNNING);
  });
}

test('another problem still says what went wrong', async (t) => {
  const summary = await summaryWhenFailing(t, 'docker', 'permission denied');
  assert.match(summary, /could not be read\. It did not run: permission denied/);
});

const SHOWN_STATES = [
  ['paused', 'Paused'],
  ['restarting', 'Restarting'],
  ['exited', 'Stopped'],
  ['created', 'Stopped'],
  ['dead', 'Stopped'],
  ['<b>odd</b>', 'Stopped'],
  ['', 'Stopped'],
];

for (const [state, shown] of SHOWN_STATES) {
  test(`a container in the state "${state}" is shown as ${shown} and off`, () => {
    const [box] = docker.read(JSON.stringify({ Names: 'box', State: state }));
    const [{ rows }] = runningRows([], [{ box, kind: docker, isOurs: true }]);
    assert.equal(rows[0].summary, `${shown} · Docker container`);
    assert.equal(rows[0].state, 'off');
  });
}
