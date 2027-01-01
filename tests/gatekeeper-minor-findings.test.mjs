import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readLog } from './gatekeeper-checks-scene.mjs';
import { branchOnOrigin, ghCalls, publishScene } from './gatekeeper-publish-scene.mjs';
import { answer } from './gatekeeper-reviewer-scene.mjs';
import { assertRefused, BRANCH } from './gatekeeper-scene.mjs';
import { newVerdict } from '../skills/noslop-setup/templates/shared/checks/gatekeeper/verdict.mjs';

const MINOR =
  '## Serious\n\n- None\n\n## Minor\n\n- src/a.mjs: the name total is unclear, call it sum.\n\nVERDICT {word} approve\n';
const SERIOUS = '## Serious\n\n- src/a.mjs: the sum is wrong.\n\n## Minor\n\n- A small thing.\n\nVERDICT {word} fix\n';
const REMAIN = '## Minor findings that remain';

function bodyOnGitHub(scene) {
  const call = ghCalls(scene)
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .findLast((args) => args[1] === 'create');
  return readFileSync(call[call.indexOf('--body-file') + 1], 'utf8');
}

test('minor findings are sent back once, and what remains is listed in the pull request', (t) => {
  const scene = publishScene(t, { attempts: 3, say: MINOR });
  const first = scene.judge({}, '--publish');
  assertRefused(first, /minor[\s\S]*the name total is unclear/i);
  assert.equal(readLog(scene).at(-1).result, 'stopped');
  assert.equal(branchOnOrigin(scene), '');
  const { status, output } = scene.judge({}, '--publish');
  assert.equal(status, 0, output);
  assert.equal(branchOnOrigin(scene), scene.built);
  const body = bodyOnGitHub(scene);
  assert.ok(body.includes(REMAIN) && body.includes('the name total is unclear, call it sum.'), body);
});

test('minor findings that came with a serious one are not sent back a second time', (t) => {
  const scene = publishScene(t, { attempts: 3, say: SERIOUS });
  assertRefused(scene.judge({}, '--publish'), /the sum is wrong[\s\S]*A small thing/);
  answer(scene, { say: MINOR });
  const { status, output } = scene.judge({}, '--publish');
  assert.equal(status, 0, output);
});

test('the last attempt is never lost to a minor finding', (t) => {
  const scene = publishScene(t, { attempts: 1, say: MINOR });
  const { status, output } = scene.judge({}, '--publish');
  assert.equal(status, 0, output);
  assert.match(bodyOnGitHub(scene), /the name total is unclear/);
});

test('a review without minor findings is published at once, without an empty list', (t) => {
  const scene = publishScene(t, {
    attempts: 3,
    say: '## Serious\n\n- None\n\n## Minor\n\n- None.\n\nVERDICT {word} approve\n',
  });
  const earlier = JSON.stringify({ remaining: ['An old finding.'] });
  scene.git('project', ['config', `branch.${BRANCH}.noslopPullRequest`, earlier]);
  const { status, output } = scene.judge({}, '--publish');
  assert.equal(status, 0, output);
  assert.ok(!bodyOnGitHub(scene).includes(REMAIN));
});

test('the text of the reviewer cannot use the pull request for anything else', (t) => {
  const finding =
    '- Ask @someone, see [this](https://example.test) `x` <img src=a> **Codex** wrote it in C:\\Users\\secret\\a.mjs';
  const scene = publishScene(t, {
    attempts: 1,
    say: `## Serious\n\n- None\n\n## Minor\n\n${finding}\nVERDICT {word} approve\n`,
  });
  const { status, output } = scene.judge({}, '--publish');
  assert.equal(status, 0, output);
  const line = bodyOnGitHub(scene)
    .split('\n')
    .find((one) => one.includes('@someone'));
  assert.match(line, /^- `[^`]+`$/);
  assert.doesNotMatch(line, /Codex|secret/);
});

function readAnswer(text) {
  const verdict = newVerdict();
  const word = /VERDICT (\S+) approve/.exec(verdict.question)[1];
  return verdict.read(`${text}\nVERDICT ${word} approve\n`);
}

const WAYS_TO_WRITE = [
  ['numbers', '## Serious\n- None\n## Minor\n1. one\n2) two', ['one', 'two']],
  ['bold headings', '**Serious**\n- None\n**Minor**\n- one', ['one']],
  ['a heading for a file', '## Serious\n- None\n## Minor\n### src/a.mjs\n- one', ['### src/a.mjs', 'one']],
  ['plain text', '## Serious\nNone.\n## Minor\none', ['one']],
  ['a finding on two lines', '## Serious\n- None\n## Minor\n- one\n  more\n- two', ['one more', 'two']],
  ['text on the line of the heading', '**Serious:** None\n**Minor:** the name is unclear', ['the name is unclear']],
  ['a finding that starts with the word', '## Serious\n- None\n## Minor\n- Minor typo in a', ['Minor typo in a']],
  ['a bold none', '## Serious\n- **None**\n## Minor\n- one', ['one']],
  ['other words for none', '## Serious\n- None found.\n## Minor\n- No findings', []],
];

for (const [name, text, minor] of WAYS_TO_WRITE) {
  test(`no minor finding is lost with ${name}`, () => {
    const read = readAnswer(text);
    assert.equal(read.isApproved, true);
    assert.deepEqual(read.minor, minor);
  });
}

for (const [name, text] of [
  ['a serious finding', '## Serious\n- a.mjs: deletes all data.\n## Minor\n- None'],
  ['a serious finding on the line of the bold heading', '**Serious:** a.mjs deletes all data\n**Minor:** None'],
  ['a serious finding on the line of the heading', '## Serious: a.mjs deletes all data\n## Minor\n- None'],
  ['a serious list that is replaced', '## Serious\n- a\n## Minor\n- None\n## Serious\n- None\n## Minor\n- None'],
  ['a second serious list', '## Serious\n- None\n## Minor\n- None\n## Serious\n- a.mjs deletes all data'],
  ['a second serious list without marks', '## Serious\n- None\n## Minor\n- None\nSerious: a.mjs deletes all data'],
  ['a quoted heading', 'It says:\n> ## Minor\n## Serious\n- None\n## Minor\n- one'],
  ['no headings', 'Fine.'],
  ['only the minor ones', '## Minor\n- one'],
  ['only the serious ones', '## Serious\n- None'],
  ['another heading', '## Serious\n- None\n## Remarks\n- one'],
]) {
  test(`an approval with ${name} is not counted`, () => assert.equal(readAnswer(text).isApproved, false));
}
