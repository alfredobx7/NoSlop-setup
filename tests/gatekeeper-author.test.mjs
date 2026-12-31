import assert from 'node:assert/strict';
import test from 'node:test';
import { Repository } from '../checks/git.mjs';
import { demandAuthor } from '../checks/gatekeeper/author.mjs';
import { assertRefused, lockedScene } from './gatekeeper-scene.mjs';
import { createProject } from './temporary-project.mjs';

const OWNER = { name: 'Test Person', email: 'test@example.com' };
const AGENT = { name: 'agent', email: 'agent@box.docker.internal' };

function commitBy({ author = {}, committer = {} }) {
  return (t) => {
    const project = createProject(t);
    project.commit('Start');
    const by = { ...OWNER, ...committer };
    const from = { ...OWNER, ...author };
    const as = ['-c', `user.name=${by.name}`, '-c', `user.email=${by.email}`];
    project.git(...as, 'commit', '--quiet', '--allow-empty', '--author', `${from.name} <${from.email}>`, '-m', 'Work');
    const repository = new Repository(project.folder);
    return () => demandAuthor({ repository, commit: repository.commitOf('HEAD') });
  };
}

test('work by the owner of the project is accepted', (t) => {
  assert.doesNotThrow(commitBy({})(t));
});

test('an owner whose name has signs that git takes away is accepted, and the agent is not', (t) => {
  const project = createProject(t);
  project.git('config', 'user.name', '"Test Person", Jr.,');
  project.commit('Start');
  const repository = new Repository(project.folder);
  const judge = () => demandAuthor({ repository, commit: repository.commitOf('HEAD') });
  assert.doesNotThrow(judge);
  project.git('-c', 'user.name=agent', 'commit', '--quiet', '--allow-empty', '-m', 'Work');
  assert.throws(judge, /reset-author/);
});

for (const [name, people] of Object.entries({
  author: { author: AGENT },
  committer: { committer: AGENT },
  'email of the author': { author: { email: AGENT.email } },
  'name of the committer': { committer: { name: AGENT.name } },
})) {
  test(`another ${name} is stopped, and the agent is told how to correct it`, (t) => {
    assert.throws(commitBy(people)(t), /reset-author/);
  });
}

test('the gatekeeper stops a commit where the agent is seen', (t) => {
  const scene = lockedScene(t);
  scene.build({ 'code.mjs': 'export const answer = 2;\n' });
  scene.git('sandbox', [
    '-c',
    'user.name=agent',
    '-c',
    'user.email=agent@box',
    'commit',
    '--amend',
    '--reset-author',
    '--no-edit',
  ]);
  assertRefused(scene.judge(), /reset-author/, 1);
});
