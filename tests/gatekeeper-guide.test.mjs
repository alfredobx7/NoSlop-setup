import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SKILL = new URL('../skills/noslop-setup/', import.meta.url);
const GUIDE = new URL('references/gatekeeper.md', SKILL);

const read = (path) => readFileSync(new URL(path, SKILL), 'utf8');

test('has a guide that is linked, whose links and commands exist', () => {
  assert.match(read('SKILL.md'), /\]\(references\/gatekeeper\.md\)/);
  assert.match(read('references/choices.md'), /^\|\s*Gatekeeper\s*\|.*None/m);
  const guide = readFileSync(GUIDE, 'utf8');
  for (const [, link] of guide.matchAll(/\]\((?!https?:|#)([^)#]+)/g)) {
    assert.ok(existsSync(new URL(link, GUIDE)), `The guide links to ${link}, which is missing`);
  }
  const commands = [...guide.matchAll(/node (checks\/[\w/.-]+\.mjs)/g)].map(([, path]) => path);
  assert.ok(commands.includes('checks/gatekeeper/judge.mjs'), 'The guide does not say how to judge');
  for (const path of commands) {
    const file = fileURLToPath(new URL(`templates/shared/${path}`, SKILL));
    assert.ok(existsSync(file), `The guide names ${path}, which is missing`);
  }
});
