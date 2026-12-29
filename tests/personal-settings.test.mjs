import assert from 'node:assert/strict';
import test from 'node:test';
import { Repository } from '../checks/git.mjs';
import { personalFingerprint } from '../checks/personal-settings.mjs';
import { hasReceipt, readReceipt, saveReceipt } from '../checks/receipt.mjs';
import { settingsAt, settingsFor } from '../checks/settings-for.mjs';
import { createProject } from './temporary-project.mjs';

const DOCKER = { program: 'docker', image: 'node:22-slim' };
const REVIEWER = { sandbox: 'my-reviewer' };
const PERSONAL = '.git/noslop/settings.json';

function projectWith(t, shared, personal) {
  const project = createProject(t);
  const all = { tools: ['gitleaks'], tests: { all: 'node --test', file: ['node', '--test'] }, hooks: [], ...shared };
  project.write('checks/settings.json', JSON.stringify(all));
  project.commit('Start');
  if (personal) project.write(PERSONAL, typeof personal === 'string' ? personal : JSON.stringify(personal));
  return { project, repository: new Repository(project.folder) };
}

for (const mode of ['fast', 'full']) {
  test(`personal choices count in a ${mode} check, and git does not see them`, (t) => {
    const personal = { sandbox: DOCKER, hooks: ['review'], gatekeeper: { reviewer: REVIEWER } };
    const { project, repository } = projectWith(t, { hooks: ['protect-main'] }, personal);
    const { sandbox, hooks, gatekeeper } = settingsFor(repository, mode);
    assert.deepEqual([sandbox, hooks, gatekeeper.reviewer], [DOCKER, ['protect-main', 'review'], REVIEWER]);
    assert.equal(project.git('status', '--porcelain', '--ignored'), '');
    assert.equal(settingsAt(repository, 'HEAD').sandbox, null);
  });
}

test('personal choices reach every worktree of the project', (t) => {
  const { project } = projectWith(t, {}, { sandbox: DOCKER });
  project.git('worktree', 'add', '--quiet', 'other', '-b', 'other');
  assert.deepEqual(settingsFor(new Repository(`${project.folder}/other`), 'full').sandbox, DOCKER);
});

test('personal choices never take away protection of the project', (t) => {
  const shared = {
    hooks: ['protect-main'],
    sandbox: { ...DOCKER, install: 'npm ci' },
    gatekeeper: { attempts: 2, reviewer: { sandbox: 'shared' } },
  };
  const personal = {
    hooks: [],
    sandbox: { program: 'podman', image: 'other', toolsOnComputer: true },
    gatekeeper: { reviewer: REVIEWER },
  };
  const settings = settingsFor(projectWith(t, shared, personal).repository, 'full');
  assert.deepEqual(settings.hooks, ['protect-main']);
  assert.deepEqual(settings.sandbox, { ...DOCKER, install: 'npm ci', program: 'podman' });
  assert.deepEqual(settings.gatekeeper, { attempts: 2, reviewer: REVIEWER });
});

for (const [name, personal] of [
  ['a key that belongs to the project', { tests: { all: 'true' } }],
  ['the word null for the sandbox', { sandbox: null }],
  ['another number of attempts', { gatekeeper: { attempts: 9, reviewer: REVIEWER } }],
  ['a misspelled reviewer', { gatekeeper: { reviewr: REVIEWER } }],
  ['a hook that does not exist', { hooks: ['none-such'] }],
  ['a list instead of an object', []],
  ['broken text', '{'],
]) {
  test(`stops on personal choices with ${name}`, (t) => {
    const { repository } = projectWith(t, {}, personal);
    assert.throws(() => settingsFor(repository, 'full'), /noslop\/settings\.json/);
  });
}

test('a green receipt counts only with the personal choices it was made with', (t) => {
  const { project, repository } = projectWith(t, {});
  const save = () =>
    saveReceipt(repository, repository.treeOf('HEAD'), { commit: 'HEAD', personal: personalFingerprint(repository) });
  save();
  assert.equal(hasReceipt(repository, 'HEAD'), true);
  project.write(PERSONAL, JSON.stringify({ sandbox: DOCKER }));
  assert.equal(hasReceipt(repository, 'HEAD'), false);
  save();
  assert.equal(hasReceipt(repository, 'HEAD'), true);
  project.write(PERSONAL, JSON.stringify({}));
  assert.equal(hasReceipt(repository, 'HEAD'), false);
});

for (const { name, during, counts } of [
  { name: 'counts when the personal choices stay the same', during: {}, counts: true },
  {
    name: 'does not count when the personal choices change during the check',
    during: { hooks: ['review'] },
    counts: false,
  },
]) {
  test(`a green check ${name}`, (t) => {
    const command = 'node change-choices.mjs';
    const shared = { tools: [], ownChecks: [{ name: 'Own check', command }], tests: { all: command, file: ['node'] } };
    const { project, repository } = projectWith(t, shared, {});
    const place = JSON.stringify(`${project.folder}/${PERSONAL}`);
    const text = JSON.stringify(JSON.stringify(during));
    project.write(
      'change-choices.mjs',
      `import { writeFileSync } from 'node:fs';\nwriteFileSync(${place}, ${text});\n`,
    );
    project.commit('Change the choices during the check');
    project.git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    const { status, output } = project.runCheck('check.mjs', {}, '--no-new-test', 'Only a pretend change');
    assert.equal(status, 0, output);
    assert.ok(readReceipt(repository, repository.treeOf('HEAD')));
    assert.equal(hasReceipt(repository, 'HEAD'), counts);
  });
}
