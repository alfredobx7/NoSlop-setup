import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, existsSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  problemWithIsolation,
  withCommands,
} from '../skills/noslop-setup/templates/shared/checks/sandbox/commands.mjs';
import { isRealFile, tarOf } from '../skills/noslop-setup/templates/shared/checks/sandbox/tar.mjs';
import { createProject } from './temporary-project.mjs';

const docker = (...args) => spawnSync('docker', args, { encoding: 'utf8', timeout: 60000 });
const hasDocker = docker('info', '--format', '{{.OSType}}').stdout?.trim() === 'linux';
const needsDocker = { skip: hasDocker ? false : 'Docker is not running on this computer' };
const onWindows = { skip: hasDocker && process.platform === 'win32' ? false : 'Needs Windows with Docker' };
const canLink = { skip: process.platform === 'win32' ? 'Links to files need more rights on Windows' : false };
const SANDBOX = { program: 'docker', image: 'node:22-slim' };
const SETTINGS = { sandbox: SANDBOX, mostSeconds: 120 };
const LOOPS = fileURLToPath(new URL('./loops-in-the-sandbox.mjs', import.meta.url));

test('a command in the sandbox reaches nothing on the computer', needsDocker, async (t) => {
  const project = createProject(t, { 'package.json': '{}\n', 'src/one.txt': 'original', 'node_modules/a/b.js': 'x' });
  process.env.NOSLOP_TEST_VALUE = 'from the computer';
  t.after(() => delete process.env.NOSLOP_TEST_VALUE);
  await withCommands(SETTINGS, { folder: project.folder, files: ['package.json'] }, async (commands) => {
    const [before] = await commands.stamps(['src/one.txt']);
    const seen = await commands.run(
      'cat src/one.txt; ls node_modules; echo changed > src/one.txt; wc -l < /proc/net/route; env; id -u; exit 7',
    );
    assert.equal(seen.exitCode, 7);
    assert.match(seen.stdout, /^original\s*1$/m);
    assert.doesNotMatch(seen.stdout, /from the computer/);
    assert.match(seen.stdout, /^1000$/m);
    const [after, missing] = await commands.stamps(['src/one.txt', 'src/none.txt']);
    assert.notEqual(before, after);
    assert.equal(missing, 'missing');
    project.write('src/two.txt', 'later');
    await commands.send(['src/two.txt']);
    assert.equal((await commands.runProgram(['cat', 'src/two.txt'])).stdout, 'later');
  });
  assert.equal(project.read('src/one.txt'), 'original');
});

test('never runs a command outside the sandbox when the program is missing', async (t) => {
  const project = createProject(t);
  const settings = { ...SETTINGS, sandbox: { program: 'noslop-missing-program', image: 'node:22-slim' } };
  await assert.rejects(
    withCommands(settings, { folder: project.folder, files: [] }, (commands) => commands.run('echo ran > ran.txt')),
    /was not found/,
  );
  assert.equal(existsSync(join(project.folder, 'ran.txt')), false);
});

test('sends every kind of file name, and never reads a name as an option', needsDocker, async (t) => {
  const long = `${'a-long-folder-name/'.repeat(8)}file.txt`;
  const files = [
    '--use-compress-program=node evil.txt',
    '@evil.txt',
    'räk 日本.txt',
    long,
    'node_modules/kept/in-git.txt',
  ];
  const project = createProject(t, Object.fromEntries(files.map((file) => [file, `text of ${file}`])));
  project.write('node_modules/other/not-in-git.txt', 'installed on this computer');
  project.write('start.sh', '#!/bin/sh\necho started\n');
  await withCommands(SETTINGS, { folder: project.folder, files }, async (commands) => {
    const before = await commands.stamps(files);
    assert.ok(!before.includes('missing'), before.join());
    for (const file of files) {
      assert.equal((await commands.runProgram(['cat', `./${file}`])).stdout, `text of ${file}`);
    }
    if (process.platform === 'win32') {
      assert.equal((await commands.run('./start.sh')).stdout, 'started\n');
    }
    assert.notEqual((await commands.run('ls node_modules/other')).exitCode, 0);
    await commands.run('echo more >> node_modules/kept/in-git.txt');
    const after = await commands.stamps(files);
    assert.deepEqual(
      files.filter((_, index) => before[index] !== after[index]),
      ['node_modules/kept/in-git.txt'],
    );
  });
});

test('sends a link as a link, and never the file on the computer that it leads to', canLink, (t) => {
  const outside = createProject(t, { 'package.json': 'text outside the project' });
  const project = createProject(t);
  symlinkSync(join(outside.folder, 'package.json'), join(project.folder, 'package.json'));
  const archive = Buffer.concat([...tarOf(project.folder, ['package.json'])]).toString('utf8');
  assert.doesNotMatch(archive, /text outside the project/);
  assert.equal(isRealFile(join(project.folder, 'package.json')), false);
});

test('proves that the sandbox is closed, and leaves out the proxies of the computer', needsDocker, async (t) => {
  const project = createProject(t, {
    'config.json': JSON.stringify({ proxies: { default: { httpProxy: 'http://name:hidden-word@proxy.example:1' } } }),
  });
  const old = process.env.DOCKER_CONFIG;
  process.env.DOCKER_CONFIG = project.folder;
  t.after(() =>
    old === undefined ? delete process.env.DOCKER_CONFIG : Object.assign(process.env, { DOCKER_CONFIG: old }),
  );
  assert.match(docker('run', '--rm', SANDBOX.image, 'env').stdout, /hidden-word/);
  assert.equal(await problemWithIsolation(SETTINGS, { folder: project.folder, files: [] }), null);
  await withCommands(SETTINGS, { folder: project.folder, files: [] }, async (commands) => {
    assert.doesNotMatch((await commands.run('env')).stdout, /hidden-word/);
  });
});

test('starts the real Docker, not a program with that name in the project', onWindows, async (t) => {
  const project = createProject(t);
  const name = 'NoDefaultCurrentDirectoryInExePath';
  const old = process.env[name];
  delete process.env[name];
  t.after(() => old !== undefined && Object.assign(process.env, { [name]: old }));
  for (const file of ['docker.exe', 'tar.exe']) {
    copyFileSync(join(process.env.SystemRoot, 'System32', 'where.exe'), join(project.folder, file));
  }
  await withCommands(SETTINGS, { folder: project.folder, files: [] }, async (commands) => {
    assert.equal((await commands.run('echo inside')).stdout, 'inside\n');
  });
});

test('the sandbox stops when the check is stopped from outside', needsDocker, async (t) => {
  const project = createProject(t);
  const check = spawn(process.execPath, [LOOPS, project.folder], { stdio: ['ignore', 'pipe', 'inherit'] });
  const [text] = await once(check.stdout, 'data');
  const container = text.toString().trim();
  assert.match(container, /^[0-9a-f]{12}$/);
  const stopped = once(check, 'close');
  check.kill('SIGKILL');
  await stopped;
  docker('wait', container);
  assert.equal(docker('ps', '--quiet', '--filter', `id=${container}`).stdout, '');
});

test('says so when a program is not in the sandbox', needsDocker, async (t) => {
  const project = createProject(t);
  await withCommands(SETTINGS, { folder: project.folder, files: [] }, async (commands) => {
    assert.match((await commands.runProgram(['no-such-program'])).startError?.message ?? '', /no-such-program/);
    assert.equal((await commands.run('exit 3')).startError, null);
  });
});

test('runs the package manager of a folder inside the project', needsDocker, async (t) => {
  const files = {
    'web/package.json': '{"private":true,"packageManager":"pnpm@10.11.0","scripts":{"test":"echo tested"}}\n',
    'web/pnpm-lock.yaml': "lockfileVersion: '9.0'\n\nimporters:\n\n  .: {}\n",
  };
  const project = createProject(t, files);
  const sandbox = { ...SANDBOX, setup: 'corepack enable', install: 'cd web && pnpm install --frozen-lockfile' };
  const place = { folder: project.folder, files: Object.keys(files) };
  await withCommands({ ...SETTINGS, sandbox }, place, async (commands) => {
    const { exitCode, stdout, stderr } = await commands.run('cd web && pnpm --version && pnpm test');
    assert.equal(exitCode, 0, stdout + stderr);
    assert.match(stdout, /^10\.11\.0$/m);
  });
});

test('makes a sandbox for package managers that corepack does not know', needsDocker, async (t) => {
  for (const text of ['{"packageManager":"bun@1.2.0"}', '{"description":"packageManager"}', 'not json']) {
    const project = createProject(t, { 'package.json': text });
    await withCommands(SETTINGS, { folder: project.folder, files: ['package.json'] }, async (commands) => {
      assert.equal((await commands.run('echo inside')).stdout, 'inside\n');
    });
  }
});
