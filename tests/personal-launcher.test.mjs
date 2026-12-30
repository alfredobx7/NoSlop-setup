import assert from 'node:assert/strict';
import test from 'node:test';
import { continueTask } from '../skills/noslop-setup/scripts/flow/continue-task.mjs';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { createProject } from './temporary-project.mjs';

const NAME = 'noslop-11111111-1111-1111-1111-111111111111';
const PERSONAL = { program: 'docker', image: 'node:24-slim', install: 'npm ci --ignore-scripts' };

async function installOfTask(t, shared) {
  const project = createProject(t);
  project.write(
    'checks/settings.json',
    JSON.stringify({ tools: ['gitleaks'], tests: { all: 'node --test', file: ['node', '--test'] }, ...shared }),
  );
  project.commit('Start');
  project.write('.git/noslop/settings.json', JSON.stringify({ sandbox: PERSONAL }));
  const source = createProject(t);
  source.git('remote', 'add', `sandbox-${NAME}`, `/sandbox/${NAME}`);
  source.git('config', `remote.sandbox-${NAME}.uploadpack`, `sbx upload-pack '${NAME}'`);
  const repository = new Repository(project.folder);
  const given = [];
  const named = [];
  const api = {
    blockedHosts: '',
    proveNetwork: async () => {},
    verifyTask: async () => {},
    execute: async (args) => {
      named.push(args.at(-1));
      return { exitCode: 0, stdout: '', stderr: '' };
    },
    runTask: async (_host, _task, _work, install) => {
      assert.deepEqual(named, ['Test Person', 'test@example.com'], 'the agent starts after git knows the author');
      given.push(...install);
    },
  };
  const task = {
    name: NAME,
    agent: 'claude',
    folder: '/work',
    project: source.folder,
    base: repository.commitOf('HEAD'),
  };
  await continueTask(api, repository, { task, work: { task: 'Go on' } });
  return given;
}

test('a task of an agent gets the programs and packages of the personal sandbox', async (t) => {
  const install = await installOfTask(t, {});
  assert.ok(install.includes(PERSONAL.image) && install.includes(PERSONAL.install), install.join(' '));
});

test('a task of an agent keeps the image and packages that the project has chosen', async (t) => {
  const install = await installOfTask(t, { sandbox: { ...PERSONAL, image: 'node:22-slim', install: 'npm ci' } });
  assert.ok(install.includes('node:22-slim') && install.includes('npm ci'), install.join(' '));
});
