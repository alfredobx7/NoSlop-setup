import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { createProject } from './temporary-project.mjs';
import {
  prepareSource,
  readTask,
  registerTask,
} from '../skills/noslop-setup/templates/shared/checks/agents/host-state.mjs';
import { proveNetwork } from '../skills/noslop-setup/templates/shared/checks/agents/network.mjs';

const name = 'noslop-12345678-1234-1234-1234-123456789abc';
const task = { name, agent: 'codex', id: 'real-id', folder: '/private' };

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'host-policy-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const project = createProject(t);
  project.write('src/feature.mjs', 'export const works = true;');
  project.commit('Base');
  const base = project.git('rev-parse', 'HEAD');
  project.write('.env', 'PRIVATE=true');
  project.write('src/feature.mjs', 'dirty');
  project.git('config', 'local.private', 'private');
  return { root, project, base };
}

test('the private source exposes only committed files and no original configuration', (t) => {
  const { root, project, base } = fixture(t);
  const source = prepareSource(root, project.folder, base);
  const git = (...args) => execFileSync('git', args, { cwd: source, encoding: 'utf8' }).trim();
  assert.equal(git('rev-parse', 'HEAD'), base);
  assert.equal(git('remote'), '');
  assert.equal(existsSync(join(source, '.env')), false);
  assert.equal(readFileSync(join(source, 'src/feature.mjs'), 'utf8'), 'export const works = true;');
  assert.doesNotMatch(git('config', '--local', '--list'), /private/);
  assert.equal(project.read('src/feature.mjs'), 'dirty');
  assert.notEqual(prepareSource(root, project.folder, base), source);
});

test('registration stays separate from the mounted source and cannot be overwritten', (t) => {
  const { root, project, base } = fixture(t);
  const source = prepareSource(root, project.folder, base);
  const record = { ...task, base, project: source };
  assert.throws(
    () => registerTask(root, project.folder, { ...record, project: project.folder }, 'sandbox'),
    /Invalid task registration/,
  );
  registerTask(root, project.folder, record, 'gatekeeper');
  const saved = readTask(root, project.folder, name);
  assert.equal(saved.mode, 'gatekeeper');
  assert.deepEqual(saved.task, record);
  assert.throws(() => registerTask(root, project.folder, record, 'sandbox'));
  assert.throws(() => readTask(root, source, name));
  assert.throws(() => readTask(root, project.folder, '../user'));
  assert.deepEqual(readdirSync(source).sort(), ['.git', 'src']);
});

test('rejects a host state directory inside the original project and a symbolic link to it', (t) => {
  const { root, project, base } = fixture(t);
  const link = join(root, 'link');
  symlinkSync(project.folder, link, 'junction');
  assert.throws(() => prepareSource(project.folder, project.folder, base));
  assert.throws(() => prepareSource(link, project.folder, base));
  assert.throws(() => prepareSource(root, project.folder, '--help'));
});

test('damaged registrations never default to local execution', (t) => {
  const { root, project, base } = fixture(t);
  const source = prepareSource(root, project.folder, base);
  registerTask(root, project.folder, { ...task, project: source, base }, 'gatekeeper');
  writeFileSync(join(root, `${name}.json`), '{}');
  assert.throws(() => readTask(root, project.folder, name));
});

function policy(change = undefined) {
  const calls = [];
  const execute = async (args) => {
    const target = args.at(-1);
    calls.push(target);
    const reply = {
      target,
      type: 'network',
      allowed: false,
      context: `sandbox:${name}`,
      action: 'net:connect:tcp',
      deny_kind: 'explicit',
    };
    change?.(reply);
    return { exitCode: 0, stdout: JSON.stringify(reply) };
  };
  return { execute, calls };
}

test('checks transport, API and SSH access against the effective sandbox policy', async () => {
  const host = policy();
  await proveNetwork(host.execute, name);
  for (const address of ['github.com:443', 'github.com:22', 'api.github.com:443', 'ssh.github.com:443']) {
    assert.ok(host.calls.includes(address));
  }
});

for (const change of [
  (reply) => {
    reply.allowed = true;
  },
  (reply) => {
    reply.context = 'sandbox:wrong';
  },
  (reply) => {
    reply.target = 'example.com:443';
  },
  (reply) => {
    reply.deny_kind = 'implicit';
  },
]) {
  test(`stops when network evidence changes ${change.name || change.toString()}`, async () => {
    await assert.rejects(proveNetwork(policy(change).execute, name));
  });
}
