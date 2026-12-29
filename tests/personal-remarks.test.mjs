import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { Repository } from '../checks/git.mjs';
import { oldFindings } from '../checks/old-findings.mjs';
import { settingsFor } from '../checks/settings-for.mjs';
import { changeSettings, GOOD, sceneWithChecks } from './gatekeeper-checks-scene.mjs';
import { answer, REVIEWER, reviewScene } from './gatekeeper-reviewer-scene.mjs';
import { REPOSITORY } from './installed-skill.mjs';
import { createProject } from './temporary-project.mjs';
import { addChecks, answerUntil, createNewProject, flow } from './walk-the-flow.mjs';

const PERSONAL = '.git/noslop/settings.json';
const SHARED = { tools: ['gitleaks'], tests: { all: 'node --test', file: ['node', '--test'] }, hooks: [] };
const ON_THIS_COMPUTER = /noslop\/settings\.json in the git folder/;

for (const [name, personal] of [
  ['no list of hooks', { hooks: null }],
  ['a reviewer without a sandbox', { gatekeeper: { reviewer: {} } }],
  ['a reviewer with a wrong limit', { gatekeeper: { reviewer: { sandbox: REVIEWER, limit: -1 } } }],
  ['a reviewer with too many minutes', { gatekeeper: { reviewer: { sandbox: REVIEWER, minutes: 9999 } } }],
]) {
  test(`personal choices with ${name} name the file on this computer`, (t) => {
    const project = createProject(t, { 'checks/settings.json': JSON.stringify(SHARED) });
    project.commit('Start');
    project.write(PERSONAL, JSON.stringify(personal));
    assert.throws(() => settingsFor(new Repository(project.folder), 'full'), ON_THIS_COMPUTER);
  });
}

test('old findings are searched again when the personal sandbox is another one', async (t) => {
  const project = createProject(t, {
    '.gitignore': 'node_modules\n',
    'checks/settings.json': JSON.stringify({ ...SHARED, tools: ['ast-grep'] }),
    'checks/rules/no-debugger.yml': 'id: no-debugger\nlanguage: js\nseverity: error\nrule:\n  pattern: debugger\n',
    'sgconfig.yml': 'ruleDirs:\n  - checks/rules\n',
    'code.js': 'debugger;\n',
  });
  mkdirSync(join(project.folder, 'node_modules'));
  symlinkSync(join(REPOSITORY, 'node_modules/@ast-grep'), join(project.folder, 'node_modules/@ast-grep'), 'junction');
  project.commit('Start');
  const repository = new Repository(project.folder);
  const savedAfter = async (personal) => {
    project.write(PERSONAL, JSON.stringify(personal));
    const context = { repository, folder: project.folder, files: repository.filesIn('HEAD'), base: 'HEAD' };
    const old = await oldFindings({ ...context, settings: settingsFor(repository, 'full') }, ['ast-grep']);
    assert.equal(old.get('ast-grep').length, 1);
    return readdirSync(join(project.folder, '.git/noslop/old-findings')).length;
  };
  assert.equal(await savedAfter({}), 1);
  assert.equal(await savedAfter({}), 1);
  assert.equal(await savedAfter({ sandbox: { program: 'docker', image: 'one:1', toolsOnComputer: true } }), 2);
  assert.equal(await savedAfter({ sandbox: { program: 'docker', image: 'two:1', toolsOnComputer: true } }), 3);
});

test('the gatekeeper says that a reviewer can also be named on this computer', (t) => {
  const scene = sceneWithChecks(t);
  scene.build(GOOD);
  assert.match(scene.judge().output, ON_THIS_COMPUTER);
});

test('the gatekeeper says where to correct a reviewer that made the code', (t) => {
  const scene = reviewScene(t);
  changeSettings(scene, { gatekeeper: { reviewer: { sandbox: 'box' } } });
  scene.build(GOOD);
  answer(scene);
  assert.match(scene.judge().output, ON_THIS_COMPUTER);
});

test('the setup names both files when the hooks are not the ones that the user chose', (t) => {
  const project = createNewProject(t);
  answerUntil(project, 'consent', { hooks: 'none' });
  project.git('switch', '--quiet', '--create', 'setup');
  assert.equal(flow(project, 'done', 'branch').status, 0);
  addChecks(project);
  project.write(PERSONAL, JSON.stringify({ hooks: ['review'] }));
  const { status, output } = flow(project, 'done', 'checks');
  assert.equal(status, 1);
  assert.match(output, ON_THIS_COMPUTER);
});
