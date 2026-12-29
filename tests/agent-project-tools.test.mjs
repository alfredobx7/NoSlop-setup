import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import test from 'node:test';
import { launchRegistered } from '../skills/noslop-setup/scripts/flow/protected.mjs';
import { runTask } from '../skills/noslop-setup/templates/shared/checks/agents/task.mjs';
import { createProject } from './temporary-project.mjs';

const ON_LINUX = { skip: process.platform === 'win32' && 'the script runs in the Linux sandbox of the agent' };
const SANDBOX = {
  program: 'docker',
  image: 'node:22-slim',
  setup: 'corepack enable',
  install: 'echo installed >> log',
};
const PROGRAMS = {
  docker: '#!/bin/sh\necho "docker $1 $2" >> "$HOME/log"\n[ ! -e "$HOME/broken-$1" ] || exit 1\necho box\n',
  sudo: '#!/bin/sh\necho "sudo $*" >> "$HOME/log"\n[ ! -e "$HOME/broken-$1" ] || exit 1\n',
};

async function commandFor(settings, files = {}) {
  const given = [];
  const api = { runTask: (_host, _task, _work, install) => given.push(install) };
  const text = JSON.stringify(settings);
  const repository = { folder: 'the folder of the user', tryGit: () => text };
  await launchRegistered(api, repository, { base: 'main', project: files.folder }, { name: 'box' }, { task: 'Go on' });
  return given.flat();
}

function sandboxOf(t) {
  const project = createProject(t, { 'package.json': '{}\n' });
  const home = join(project.folder, '.git', 'home');
  const programs = join(home, 'programs');
  mkdirSync(programs, { recursive: true });
  for (const [name, text] of Object.entries(PROGRAMS)) {
    writeFileSync(join(programs, name), text);
    chmodSync(join(programs, name), 0o755);
  }
  const log = join(home, 'log');
  const run = (command) =>
    spawnSync(command[0], command.slice(1), {
      cwd: project.folder,
      encoding: 'utf8',
      env: { ...process.env, HOME: home, PATH: `${programs}${delimiter}${process.env.PATH}` },
    });
  return { project, home, run, logged: () => (existsSync(log) ? readFileSync(log, 'utf8') : '') };
}

test('the agent gets the programs of the test image before the packages', ON_LINUX, async (t) => {
  const { project, run, logged } = sandboxOf(t);
  const { status, stderr } = run(await commandFor({ sandbox: SANDBOX }));
  assert.equal(status, 0, stderr);
  assert.match(
    logged(),
    /docker create node:22-slim[\s\S]*sudo tar [^\n]*\/usr\/local[\s\S]*sudo sh -ec corepack enable/,
  );
  assert.equal(project.read('log'), 'installed\n');
});

test('a resumed task keeps its programs, and installs the packages again', ON_LINUX, async (t) => {
  const { project, run, logged } = sandboxOf(t);
  const command = await commandFor({ sandbox: SANDBOX });
  run(command);
  run(command);
  assert.equal(logged().match(/docker create/g).length, 1);
  assert.equal(project.read('log'), 'installed\ninstalled\n');
  run(await commandFor({ sandbox: { ...SANDBOX, image: 'node:24-slim' } }));
  assert.match(logged(), /docker create node:24-slim/);
});

test('an image that cannot be read stops the task, and is tried again the next time', ON_LINUX, async (t) => {
  const { home, project, run, logged } = sandboxOf(t);
  const command = await commandFor({ sandbox: SANDBOX });
  writeFileSync(join(home, 'broken-create'), '');
  assert.notEqual(run(command).status, 0);
  assert.notEqual(run(command).status, 0);
  assert.equal(logged().match(/docker create/g).length, 2);
  assert.equal(existsSync(join(project.folder, 'log')), false);
});

test('a copy that fails stops the task, and leaves no container behind', ON_LINUX, async (t) => {
  const { home, project, run, logged } = sandboxOf(t);
  writeFileSync(join(home, 'broken-cp'), '');
  assert.notEqual(run(await commandFor({ sandbox: SANDBOX })).status, 0);
  assert.match(logged(), /docker rm box/);
  assert.doesNotMatch(logged(), /sudo/);
  assert.equal(existsSync(join(project.folder, 'log')), false);
});

test('a setup command that fails stops the task, and is tried again the next time', ON_LINUX, async (t) => {
  const { home, project, run, logged } = sandboxOf(t);
  const command = await commandFor({ sandbox: SANDBOX });
  writeFileSync(join(home, 'broken-sh'), '');
  assert.notEqual(run(command).status, 0);
  assert.equal(existsSync(join(project.folder, 'log')), false);
  rmSync(join(home, 'broken-sh'));
  assert.equal(run(command).status, 0);
  assert.equal(logged().match(/sudo sh -ec corepack enable/g).length, 2);
});

test('the store of pnpm is never part of the work of the agent', ON_LINUX, async (t) => {
  const { project, run } = sandboxOf(t);
  run(await commandFor({ sandbox: { ...SANDBOX, install: 'mkdir .pnpm-store && touch .pnpm-store/one' } }));
  assert.doesNotMatch(project.git('status', '--short'), /pnpm-store/);
});

test('an agent gets its programs also when the tests run on the computer', async (t) => {
  const { folder } = createProject(t, { 'package-lock.json': '{}' });
  const command = await commandFor({ sandbox: null }, { folder });
  assert.ok(command.includes('npm ci'), command.join(' '));
  assert.ok(command.some((part) => /node:\d+-slim$/.test(part)));
});

test('the image of uv comes from a registry that the closed network of the agent can reach', async () => {
  const image = 'ghcr.io/astral-sh/uv:python3.13-bookworm-slim';
  const command = await commandFor({ sandbox: { ...SANDBOX, image } });
  assert.ok(command.includes('docker.io/astral/uv:python3.13-bookworm-slim'));
  assert.ok(!command.includes(image));
});

test('the reason is shown when the programs or the packages cannot be installed', async (t) => {
  const { folder } = createProject(t);
  const name = 'noslop-11111111-1111-1111-1111-111111111111';
  const box = {
    name,
    id: 'one',
    agent: 'claude',
    status: 'running',
    workspaces: [folder],
    mounts: [`${folder}:/run/sandbox/source:ro`],
    effective_working_dir: '/work',
  };
  const execute = async (args) => {
    const isInstall = args.includes('install-now');
    return {
      exitCode: isInstall ? 1 : 0,
      stdout: args[0] === 'ls' ? JSON.stringify([box]) : 'ERR_PNPM_NO_LOCKFILE',
      stderr: isInstall ? `pnpm: not found${'.'.repeat(5000)}` : '',
    };
  };
  const task = { name, id: 'one', agent: 'claude', folder: '/work', base: 'a', project: folder };
  const host = { execute, agent: 'claude', base: 'a', project: folder };
  await assert.rejects(
    runTask(host, task, { task: 'x', seconds: 1, limit: '1' }, ['install-now']),
    /ERR_PNPM_NO_LOCKFILE/,
  );
});
