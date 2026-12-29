import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (file) => readFileSync(new URL(`../skills/noslop-setup/${file}`, import.meta.url), 'utf8');

test('the skill asks where the environment should be before it starts', () => {
  const steps = read('SKILL.md').split('## Follow the steps')[1];
  const first = steps.match(/^1\. .*/m)[0];
  assert.match(first, /flow\.mjs where/);
  assert.match(first, /references\/where\.md/);
});

test('the guide has every place', () => {
  const guide = read('references/where.md');
  for (const place of ['shared', 'personal', 'copy', 'both']) assert.match(guide, new RegExp(`^\\| \`${place}\``, 'm'));
});

test('the guide for removing names the personal files too', () => {
  const removal = read('references/update.md').split('## Remove')[1];
  assert.match(removal, /\.claude\/settings\.local\.json/);
  assert.match(removal, /noslop\/settings\.json/);
});
