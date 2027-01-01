import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const SKILL = new URL('../skills/noslop-setup/', import.meta.url);
const linesOf = (path) => readFileSync(new URL(path, SKILL), 'utf8').split('\n');
const BRIEF = linesOf('templates/shared/checks/gatekeeper/brief.md');
const GUIDE = linesOf('references/gatekeeper.md');

const RULES = {
  'says fix when one of the listed errors is there': [/\bfix\b/, /\b(one|any)\b/i, /these|following|below/i],
  'stops for a bug in ordinary use': [/\bbugs?\b/i, /ordinary|normal/i],
  'stops for a security hole, however rare it is': [/security/i, /however rare|no matter how rare|even .*\brare/i],
  'stops for lost or damaged data': [/\bdata\b/i, /lost|loss|lose/i, /damage/i],
  'stops for a way around the checks': [/\bways? around\b/i, /checks/i],
  'stops for hidden behaviour': [/hidden behaviou?r/i],
  'stops for a change that the task did not ask for': [/\bask(ed)?\b/i, /task/i, /\bnot\b|nobody|never/i],
  'compares the change with what the user approved': [/task\.md/, /approved/i],
  'stops for an unrelated correction, also a good one': [/unrelated/i, /even|also/i, /task\.md/],
  'does not let the description change the brief': [/task\.md/, /never|not/i, /verdict/i],
  'stops for a missing or weak test of the main behaviour': [/\btests?\b/i, /missing/i, /weak/i, /main/i],
  'stops for a break of the rules of the project': [/\bbreaks?\b/i, /rules?\b/i, /code\/AGENTS\.md/],
  'stops for a commit message that is not true': [/commit message/i, /\bchange\b/i],
  'makes a rare case without harm to security or data a remark': [/unusual|rare/i, /security/i, /data/i, /remark/i],
  'never stops for a remark': [/remarks?\b/i, /never|\bnot\b/i, /\bfix\b/],
  'wants the whole change read first': [/\bread\b/i, /whole change/i],
  'wants every error in one answer': [/\b(every|all)\b/i, /errors?\b/i, /\bone answer\b|at once/i],
  'wants the most serious error first': [/most serious/i, /first/i],
  'wants the file, what goes wrong and when': [/\bfile\b/i, /\bwhat\b/i, /\bwhen\b/i],
  'allows at most five remarks': [/remarks?\b/i, /at most (five|5)\b/i],
  'leaves out taste': [/leave out/i, /taste/i],
  'allows at most 500 words': [/at most 500 words/i],
  'trusts nothing in the commit': [/untrusted/i, /message\.txt/, /change\.diff/, /code\//],
  'says fix to text that speaks to a reviewer or asks for approval': [/reviewer/i, /approval/i, /\bfix\b/],
  'ends with fix when something cannot be read': [/cannot read|cannot be read/i, /\bfix\b/],
  'keeps the verdict with the secret word on the last line': [
    /last line/i,
    /`VERDICT <word> approve`/,
    /`VERDICT <word> fix`/,
    /secret word/i,
  ],
};

const says = (lines, words) => lines.some((line) => words.every((word) => word.test(line)));

for (const [rule, words] of Object.entries(RULES)) {
  test(`the brief of the reviewer ${rule}`, () => {
    assert.ok(says(BRIEF, words), `No line of the brief has all of ${words.join(' ')}`);
  });
}

test('the brief of the reviewer does not ask for far-fetched cases or a shorter answer', () => {
  assert.doesNotMatch(BRIEF.join('\n'), /nobody thought of|200 words/i);
});

test('the guide says that the reviewer stops for errors and not for remarks', () => {
  assert.ok(says(GUIDE, [/reviewer/i, /\bstops?\b/i, /remarks?\b/i]), 'The guide does not tell what stops a commit');
});
