import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { sandboxGroups } from '../skills/noslop-setup/templates/shared/checks/environment/sandbox/sandbox-rows.mjs';
import { createWithFiles, minimalSettings, openEnvironment, putFirstInPath } from './environment-dashboard.mjs';

const SANDBOX = { program: 'docker', image: 'node:22-slim', install: 'npm ci' };
const CHECKS = 'Sandbox of the checks';
const PROGRAMS = 'Programs that can run a sandbox';
const FILES = 'Container files in the project';

function putDocker(t, engine) {
  const folder = mkdtempSync(join(tmpdir(), 'noslop-docker-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const version = 'Docker version 29.1.0, build test';
  const [answer, code] = engine ? [engine, 0] : ['Cannot connect to the Docker daemon', 1];
  writeFileSync(
    join(folder, 'docker'),
    `#!/bin/sh\nif [ "$2" = --format ]; then echo "${answer}"; exit ${code}; fi\necho "${version}"\n`,
  );
  chmodSync(join(folder, 'docker'), 0o755);
  writeFileSync(
    join(folder, 'docker.cmd'),
    `@echo off\r\nif "%2"=="--format" (\r\necho ${answer}\r\nexit /b ${code}\r\n)\r\necho ${version}\r\n`,
  );
  putFirstInPath(t, folder);
}

const withSandbox = (sandbox) => ({ 'checks/settings.json': minimalSettings({ sandbox }) });

test('shows the sandbox that the checks run in, and that its program is running', async (t) => {
  putDocker(t, 'linux/29.1.0');
  const { text, find } = await openEnvironment(t, createWithFiles(t, withSandbox(SANDBOX)));
  assert.match(text, /href="#sandbox"/);
  const chosen = find(CHECKS, 'Docker');
  assert.equal(chosen.state, 'passed');
  assert.match(chosen.summary, /tests.*run closed off.*node:22-slim/);
  assert.match(chosen.body, /npm ci/);
  const program = find(PROGRAMS, 'Docker');
  assert.deepEqual([program.state, program.version], ['passed', '29.1.0']);
  assert.match(program.summary, /Installed and running/);
});

test('says that the checks stop when the program of the sandbox cannot run them', async (t) => {
  const project = createWithFiles(t, withSandbox(SANDBOX));
  for (const { engine, reason } of [
    { engine: null, reason: /Installed, but not running/ },
    { engine: 'windows/29.1.0', reason: /Windows containers/ },
  ]) {
    putDocker(t, engine);
    const { find } = await openEnvironment(t, project);
    assert.equal(find(CHECKS, 'Docker').state, 'failed');
    assert.match(find(CHECKS, 'Docker').summary, reason);
    assert.match(find(CHECKS, 'Docker').summary, /checks stop/);
  }
});

test('a program that is slow to answer is not called stopped', () => {
  const [checks, programs] = sandboxGroups({
    settings: () => ({ settings: { sandbox: SANDBOX } }),
    programs: {
      docker: { version: '29.1.0' },
      dockerEngine: { isTooSlow: true, problem: 'It did not answer in 20 seconds' },
      podman: { isMissing: true },
      podmanEngine: { isMissing: true },
    },
    project: { files: () => [] },
  });
  for (const { state, summary } of [checks.rows[0], programs.rows[0]]) {
    assert.equal(state, 'unknown');
    assert.match(summary, /not known if it is running/);
  }
});

test('no sandbox is no problem, and says where the tests run instead', async (t) => {
  putDocker(t, null);
  const { find } = await openEnvironment(t, createWithFiles(t, withSandbox(null)));
  assert.equal(find(CHECKS, 'No sandbox').state, 'skipped');
  assert.match(find(CHECKS, 'No sandbox').summary, /directly on this computer/);
  assert.equal(find(PROGRAMS, 'Docker').state, 'skipped');
  assert.equal(find(FILES, 'No container files').state, 'skipped');
});

test('settings that cannot be read are not called no sandbox', async (t) => {
  putDocker(t, 'linux/29.1.0');
  const { find } = await openEnvironment(t, createWithFiles(t, { 'checks/settings.json': '{ broken' }));
  assert.equal(find(CHECKS, 'Not known').state, 'warned');
  assert.match(find(CHECKS, 'Not known').summary, /could not be read/);
});

test('lists the container files of the project', async (t) => {
  putDocker(t, 'linux/29.1.0');
  const files = [
    'Dockerfile',
    'api/Dockerfile.dev',
    'web.Dockerfile',
    'compose.yaml',
    '.devcontainer/devcontainer.json',
  ];
  const others = [
    'Dockerfile.dockerignore',
    'dockerfile.md',
    'Dockerfile.dev.dockerignore',
    'docs/docker.md',
    'src/compose.js',
  ];
  const project = createWithFiles(t, Object.fromEntries([...files, ...others].map((file) => [file, '{}\n'])));
  const { inGroup, find } = await openEnvironment(t, project);
  assert.deepEqual(
    inGroup(FILES)
      .map(({ name }) => name)
      .sort(),
    [...files].sort(),
  );
  assert.match(find(FILES, 'compose.yaml').summary, /several containers/);
  assert.equal(find(CHECKS, 'No sandbox').state, 'skipped');
});
