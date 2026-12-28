import assert from 'node:assert/strict';
import test from 'node:test';
import { sceneFor } from './lint-in-sandbox-scene.mjs';

const LIST = 'checks/tools.json';
const list = (npm, python = {}) => JSON.stringify({ npm, python });
const textOf = (build) => Object.values(build).join('\n');

test('a tool from checks/tools.json is in the recipe of the image with its exact version', (t) => {
  const files = { [LIST]: list({ '@ast-grep/cli': '0.51.4' }, { ruff: '0.9.0' }) };
  const project = sceneFor(t, { files });
  project.write('code.py', 'CODE_OF_THE_PROJECT = 1\n');
  const first = project.check();
  assert.equal(first.status, 0, first.output);
  const [build] = project.noted('builds.jsonl');
  assert.match(textOf(build), /ruff(==|@)0\.9\.0/, first.output);
  assert.match(textOf(build), /@ast-grep\/cli(@|"\s*:\s*")0\.51\.4/);
  assert.doesNotMatch(textOf(build), /CODE_OF_THE_PROJECT/);
  project.write(LIST, list({ '@ast-grep/cli': '0.51.4' }, { ruff: '0.9.1' }));
  const changed = project.check();
  assert.equal(project.noted('builds.jsonl').length, 2, changed.output);
  assert.match(textOf(project.noted('builds.jsonl')[1]), /ruff(==|@)0\.9\.1/);
});

test('an image without Node.js gets what Biome needs', (t) => {
  const sandbox = { program: 'docker', image: 'python:3.13-slim' };
  const files = { [LIST]: list({ '@biomejs/biome': '2.3.0' }) };
  const project = sceneFor(t, { tools: ['biome'], sandbox, files });
  project.write('bad.mjs', 'BAD\n');
  const { output } = project.check();
  assert.match(output, /Found by the image/);
  const recipe = textOf(project.noted('builds.jsonl')[0]);
  assert.match(recipe, /@biomejs\/biome(@|"\s*:\s*")2\.3\.0/);
  assert.match(recipe, /\bnode(js)?\b/);
});

test('a second commit check builds no new image and copies no node_modules', (t) => {
  const project = sceneFor(t, { tools: ['biome'], files: { 'package.json': '{"private":true}\n' } });
  project.write('node_modules/added/index.js', 'export const added = 1;\n');
  project.write('one.mjs', 'export const one = 1;\n');
  const first = project.check('commit');
  assert.equal(first.status, 0, first.output);
  project.write('one.mjs', 'export const one = 2;\n');
  const second = project.check('commit');
  assert.equal(second.status, 0, second.output);
  const builds = project.noted('builds.jsonl');
  assert.equal(builds.length, 1, second.output);
  assert.deepEqual(
    Object.keys(builds[0]).filter((file) => file.includes('node_modules')),
    [],
  );
  assert.deepEqual(project.noted('computer.jsonl'), [], second.output);
});
