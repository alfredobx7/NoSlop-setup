import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SKILL = fileURLToPath(new URL('../skills/noslop-setup/', import.meta.url));

const MAKERS_TEST_STATUS = [
  /\bwe(?:['’]ve| have| had)?(?: not| never| only| also| yet)*(?: been able to)? (?:tried|tested)\b/i,
  /\b(?:we (?:did not|didn['’]t|could not)|we have(?: not|n['’]t)) (?:yet )?(?:try|test|tried|tested)\b/i,
  /\b(?:tried|tested) (?:\w+ )?by us\b/i,
  /\b(?:is|are|was|were|has been|have been)(?: not|n['’]t| never| less| barely| hardly)(?: yet| been)? (?:tried|tested)\b/i,
  /\b(?:has|have) (?:not|never) (?:yet )?been (?:tried|tested)\b/i,
];

const saysTestStatus = (line) => MAKERS_TEST_STATUS.some((wording) => wording.test(line));

const whatToDo = (places) =>
  `Stopped: the skill says what its makers have or have not tried or tested:\n${places.join('\n')}\nWhy: the agent that reads it then advises against a part that the user should be offered.\nInstead: take these words out and let the setup prove it on the user's computer, for example with --prove or the step "sandbox", and say what to do when that proof fails.`;

const placesIn = (path) =>
  readFileSync(path, 'utf8')
    .split('\n')
    .flatMap((line, index) => (saysTestStatus(line) ? [`${relative(SKILL, path)}:${index + 1}: ${line.trim()}`] : []));

const SENTENCES = [
  ['We have not tried Codex, macOS or Linux yet.', true],
  ['We have tried Claude Code on Windows.', true],
  ["We haven't tested it on Linux.", true],
  ['Codex in a sandbox is not tried by us yet.', true],
  ['Podman is not tried as much as Docker.', true],
  ['This has never been tested on macOS.', true],
  ['If you did not run it, write "Not tried" and why.', false],
  ['A push to `main` is tried when the user wants it stopped.', false],
  ['It is tried in a copy, so nothing in the project changes.', false],
  ['Tell the user what was tested, and what is not done.', false],
  ['We recommend it for Claude Code and Codex.', false],
];

for (const [sentence, isStopped] of SENTENCES) {
  test(`${isStopped ? 'stops' : 'leaves alone'}: ${sentence}`, () => {
    assert.equal(saysTestStatus(sentence), isStopped);
  });
}

test('the skill does not say what its makers have tried', () => {
  const places = readdirSync(SKILL, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .flatMap((entry) => placesIn(join(entry.parentPath, entry.name)));
  assert.equal(places.length, 0, whatToDo(places));
});
