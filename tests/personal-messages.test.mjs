import assert from 'node:assert/strict';
import test from 'node:test';
import { answer, REVIEWER, reviewScene } from './gatekeeper-reviewer-scene.mjs';
import { addChecks, answerUntil, createNewProject, flow } from './walk-the-flow.mjs';

const PERSONAL = '.git/noslop/settings.json';
const ON_THIS_COMPUTER = /noslop\/settings\.json in the git folder/;

function projectWithSharedChoices(t) {
  const project = createNewProject(t);
  answerUntil(project, 'consent', { hooks: 'none' });
  project.git('switch', '--quiet', '--create', 'setup');
  assert.equal(flow(project, 'done', 'branch').status, 0);
  addChecks(project);
  return project;
}

test('the setup names the file on this computer when another sandbox is chosen there', (t) => {
  const project = projectWithSharedChoices(t);
  project.write(PERSONAL, JSON.stringify({ sandbox: { program: 'docker', image: 'node:22-slim' } }));
  const { status, output } = flow(project, 'done', 'checks');
  assert.equal(status, 1);
  assert.match(output, /"sandbox" in/);
  assert.match(output, ON_THIS_COMPUTER);
});

test('the setup says what to do with old personal choices when the project holds the choices', (t) => {
  const project = projectWithSharedChoices(t);
  project.write(PERSONAL, JSON.stringify({ hooks: ['review'] }));
  assert.match(flow(project, 'done', 'checks').output, /move that file away after a yes/);
});

test('the gatekeeper names the file on this computer when the reviewer cannot have a limit', (t) => {
  const scene = reviewScene(t, { reviewer: { limit: 2 } });
  answer(scene, { entry: { name: REVIEWER, agent: 'codex' } });
  const { output } = scene.judge();
  assert.match(output, /cannot use "limit"/);
  assert.match(output, ON_THIS_COMPUTER);
});

test('a reviewer is not left out in silence when the project holds the choices', (t) => {
  const project = createNewProject(t);
  answerUntil(project, 'choices');
  const options = ['--hooks', 'none', '--agents', 'none', '--sandbox', 'none', '--answer', 'Yes'];
  const { status, output } = flow(project, 'done', 'consent', ...options, '--reviewer', 'my-reviewer');
  assert.equal(status, 1);
  assert.match(output, /--choices personal/);
});
