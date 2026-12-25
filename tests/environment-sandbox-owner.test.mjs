import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import disk, * as fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { ownershipOf } from '../skills/noslop-setup/templates/shared/checks/environment/sandbox/running/ownership.mjs';
import { createWithFiles, openEnvironment, useVariables } from './environment-dashboard.mjs';

const FAKE = `import { readFileSync } from 'node:fs';
const [program] = process.argv.slice(2);
process.stdout.write(program === 'docker' ? readFileSync(new URL('docker.json', import.meta.url)) : '[]');
`;

function fakePrograms(t, containers) {
  const folder = fs.mkdtempSync(join(tmpdir(), 'noslop-owner-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const script = join(folder, 'fake.mjs');
  fs.writeFileSync(script, FAKE);
  fs.writeFileSync(join(folder, 'docker.json'), containers);
  for (const name of ['sbx', 'docker', 'podman']) {
    fs.writeFileSync(join(folder, name), `#!/bin/sh\nexec "${process.execPath}" "${script}" ${name} "$@"\n`);
    fs.writeFileSync(join(folder, `${name}.cmd`), `@"${process.execPath}" "${script}" ${name} %*\r\n`);
    fs.chmodSync(join(folder, name), 0o755);
  }
  useVariables(t, { PATH: `${folder}${delimiter}${process.env.PATH}` });
}

const containerOfChecks = (name, ...labels) =>
  JSON.stringify({ Names: name, State: 'running', Labels: ['noslop-sandbox=container', ...labels].join(',') });

test('a container of the checks belongs to the project that started it', async (t) => {
  const project = createWithFiles(t);
  const containers = [
    containerOfChecks('mine', `noslop-project=${project.folder}`),
    containerOfChecks('theirs', `noslop-project=${project.folder}-other`),
    containerOfChecks('unknown'),
  ];
  fakePrograms(t, containers.join('\n'));
  const { inGroup } = await openEnvironment(t, project);
  const shown = (group) => inGroup(group).map(({ name, body }) => `${name} ${/mine|theirs|unknown/.exec(body)}`);
  assert.deepEqual(shown('Sandboxes on this computer'), ['The checks mine']);
  assert.deepEqual(shown('Sandboxes of other projects').sort(), ['The checks theirs', 'The checks unknown']);
});

for (const folder of ['\\\\host\\share', '//host/share']) {
  test(`the network folder ${folder} is never looked at`, async (t) => {
    const repository = { tryGit: (command) => (command === 'config' ? 'https://example.com/project.git' : '') };
    const isOfProject = ownershipOf({ folder: tmpdir(), isAround: () => false, repository });
    const asked = [
      t.mock.method(disk.realpathSync, 'native', (path) => path),
      t.mock.method(disk, 'statSync', () => ({ isDirectory: () => true })),
      t.mock.method(childProcess, 'spawn', () => assert.fail('a program was started')),
    ];
    syncBuiltinESMExports();
    t.after(() => {
      t.mock.restoreAll();
      syncBuiltinESMExports();
    });
    assert.equal(await isOfProject(folder), false);
    assert.deepEqual(
      asked.map(({ mock }) => mock.callCount()),
      [0, 0, 0],
    );
  });
}
