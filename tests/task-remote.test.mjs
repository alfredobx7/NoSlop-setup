import { chmodSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { connectTask } from '../skills/noslop-setup/scripts/flow/task-remote.mjs';
import { createProject } from './temporary-project.mjs';

const name = 'noslop-12345678-1234-1234-1234-123456789abc';
const remote = `sandbox-${name}`;
const address = `/sandbox/${name}`;

test('only registers the verified sandbox transport and never copies a host credential', (t) => {
  const project = createProject(t);
  const source = createProject(t);
  const task = { name, project: source.folder };
  const host = new Repository(project.folder);
  source.git('remote', 'add', remote, 'https://example.invalid/repo');
  assert.throws(() => connectTask(host, task), /transport/);
  assert.equal(project.git('remote'), '');
  source.git('remote', 'set-url', remote, address);
  connectTask(host, task);
  connectTask(host, task);
  assert.equal(project.git('remote', 'get-url', remote), address);
  assert.equal(project.git('remote'), remote);
});

test('refuses to replace an existing remote or permit an ambiguous address', (t) => {
  const project = createProject(t);
  const source = createProject(t);
  const host = new Repository(project.folder);
  const task = { name, project: source.folder };
  source.git('remote', 'add', remote, address);
  project.git('remote', 'add', remote, '/other');
  assert.throws(() => connectTask(host, task), /different/);
  assert.equal(project.git('remote', 'get-url', remote), '/other');
  source.git('remote', 'set-url', '--add', remote, '/wrong');
  assert.throws(() => connectTask(host, task), /transport/);
});

test('uses the trusted sandbox upload command and refuses a changed host command', (t) => {
  const project = createProject(t);
  const source = createProject(t);
  const host = new Repository(project.folder);
  const task = { name, project: source.folder };
  source.git('remote', 'add', remote, address);
  const key = `remote.${remote}.uploadpack`;
  source.git('config', key, 'untrusted');
  connectTask(host, task);
  assert.equal(host.tryGit('config', '--get-all', key), `sbx upload-pack '${name}'`);
  project.git('config', key, 'changed');
  assert.throws(() => connectTask(host, task), /transport/);
  assert.throws(() => connectTask(host, { ...task, name: "bad'name" }), /transport/);
});

test('Git fetch reads the branch through the sandbox upload command', (t) => {
  const project = createProject(t);
  const source = createProject(t);
  const tools = createProject(t);
  source.commit('Sample');
  source.git('remote', 'add', remote, address);
  tools.write(
    'sbx',
    '#!/bin/sh\nset -eu\ntest "$1" = upload-pack\ntest "$2" = "$EXPECTED"\nexec git upload-pack "$SOURCE"\n',
  );
  chmodSync(join(tools.folder, 'sbx'), 0o755);
  connectTask(new Repository(project.folder), { name, project: source.folder });
  const env = { PATH: tools.folder + delimiter + process.env.PATH, EXPECTED: name, SOURCE: source.folder };
  project.gitWith(env, 'fetch', remote, 'HEAD');
  assert.equal(project.git('rev-parse', 'FETCH_HEAD'), source.git('rev-parse', 'HEAD'));
});
