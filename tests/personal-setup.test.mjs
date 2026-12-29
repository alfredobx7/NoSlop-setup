import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { tryEveryTool } from '../skills/noslop-setup/scripts/flow/trial.mjs';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { createProject } from './temporary-project.mjs';
import { addChecks, answerUntil, createNewProject, flow } from './walk-the-flow.mjs';

const PERSONAL = '.git/noslop/settings.json';

test('the setup accepts a sandbox that is only among the personal choices', (t) => {
  const project = createNewProject(t);
  answerUntil(project, 'consent', { sandbox: 'docker' });
  project.git('switch', '--quiet', '--create', 'setup');
  assert.equal(flow(project, 'done', 'branch').status, 0);
  addChecks(project);
  const { sandbox, ...shared } = JSON.parse(project.read('checks/settings.json'));
  assert.equal(sandbox.program, 'docker');
  project.write('checks/settings.json', JSON.stringify(shared));
  assert.equal(flow(project, 'done', 'checks').status, 1);
  project.write(PERSONAL, JSON.stringify({ sandbox }));
  const { status, output } = flow(project, 'done', 'checks');
  assert.equal(status, 0, output);
});

test('the trial of the tools never runs a check of the project outside the personal sandbox', async (t) => {
  const project = createProject(t);
  const marker = join(project.folder, '.git', 'ran-on-the-computer');
  const command = 'node leave-marker.mjs';
  const settings = { tools: [], ownChecks: [{ name: 'Own check', command }], tests: { all: command, file: ['node'] } };
  project.write('checks/settings.json', JSON.stringify(settings));
  project.write(
    'leave-marker.mjs',
    `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(marker)}, '');\n`,
  );
  project.commit('Start');
  project.write(PERSONAL, JSON.stringify({ sandbox: { program: 'podman', image: 'noslop.invalid/none:1' } }));
  await tryEveryTool(new Repository(project.folder), ['Own check|new-file.txt|wrong']).catch(() => {});
  assert.equal(existsSync(marker), false);
});
