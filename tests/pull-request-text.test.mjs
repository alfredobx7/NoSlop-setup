import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { aiMentionsIn, namesAnAi } from '../skills/noslop-setup/templates/shared/checks/hooks/ai-mentions.mjs';
import { commitTexts } from '../skills/noslop-setup/templates/shared/checks/hooks/commit-texts.mjs';
import { compose } from '../skills/noslop-setup/templates/shared/checks/pull-request/compose.mjs';
import { problemsIn } from '../skills/noslop-setup/templates/shared/checks/pull-request/description.mjs';
import { createProject } from './temporary-project.mjs';

const ENGLISH = { pullRequestLanguage: 'English', hooks: ['ai-names'] };
const BODY =
  "## What's new\n\n- The start page shows the name of the user.\n\n## Why\n\nPeople did not see that they were signed in.\n";
const TESTS = '\n## Tests run\n\n- Tests: passed, exit code 0\n';

test('lets no name of an AI tool through, but file names', () => {
  for (const text of [
    'Claude wrote the login page',
    'Made by codex.',
    'Ask ChatGPT',
    'The `Claude` hooks',
    'GPT-5 did it',
    'Claude-generated login page',
    '_Claude_ wrote this',
    '@claude wrote this',
    'Let Claude Code write it',
    '`Claude wrote and/or tested this`',
    'Claude Wrote This Page',
    'Claude-Code did it',
    'Open it in Claude Desktop',
    'Cla\u200bude wrote this',
    `${'*'.repeat(100_000)} Claude wrote this`,
  ]) {
    assert.notDeepEqual(aiMentionsIn(text), [], text);
  }
  for (const text of [
    'Change `.claude/settings.json`',
    '.claude/settings.json: changed',
    'See CLAUDE.md',
    `\`${'/'.repeat(100_000)} x\``,
    'Move the cursor',
    'Signed-off-by: Claude Dupont <claude.dupont@example.fr>',
    'Make the parser easier to grok',
  ]) {
    assert.deepEqual(aiMentionsIn(text), [], text);
  }
});

test('lets the names through when the user said no to the hook', () => {
  const text = { title: 'Use Claude Code for the summary', body: BODY };
  assert.match(problemsIn(text, ENGLISH).join('\n'), /names an AI tool/);
  assert.deepEqual(problemsIn(text, { ...ENGLISH, hooks: [] }), []);
});

test('shows a video in the description', () => {
  const receipt = { checks: [], lookAt: [] };
  const media = { commit: 'abc', rows: [], videos: [{ caption: 'The menu opens', name: '1-video.mp4' }] };
  assert.match(
    compose(BODY, receipt, media),
    /## Before and after\n\n- The menu opens: \[watch the video\]\(\.\.\/blob\/abc\/1-video\.mp4\)/,
  );
});

function readOnGitHub(t, changes, prepare = () => {}) {
  const settings = {
    base: 'main',
    tools: ['gitleaks'],
    tests: { all: 'node --test', file: ['node', '--test'] },
    screenshots: true,
  };
  const project = createProject(t, { 'checks/settings.json': JSON.stringify(settings) });
  project.commit('Initial commit');
  const base = project.git('rev-parse', 'HEAD');
  prepare(project);
  project.commit('Show the name');
  const head = project.git('rev-parse', 'HEAD');
  const request = {
    title: 'Show the name',
    body: BODY + TESTS,
    base: { sha: base },
    head: { sha: head, ref: 'show-name' },
  };
  const file = join(project.folder, '.git', 'event.json');
  writeFileSync(file, JSON.stringify({ pull_request: { ...request, ...changes(request) } }));
  return project.runCheck('pr-text.mjs', { GITHUB_EVENT_PATH: file });
}

test('reads the title, text, branch and commits on GitHub', (t) => {
  const same = () => ({});
  assert.equal(readOnGitHub(t, same).status, 0);
  const wrong = [
    [() => ({ body: null }), /"## What's new" is missing/],
    [() => ({ body: `${BODY}${TESTS}\n## Notes\n\n${'word '.repeat(200)}` }), /the limit is 200/],
    [() => ({ body: `${BODY}${TESTS}\n## Notes\n\nDet är nytt och det fungerar inte.` }), /Swedish/],
    [() => ({ body: `${'word '.repeat(201)}\n${BODY}${TESTS}` }), /the limit is 200/],
    [() => ({ body: `Det är nytt och det fungerar inte.\n\n${BODY}${TESTS}` }), /Swedish/],
    [() => ({ body: BODY }), /"## Tests run" is missing/],
    [() => ({ title: 'Claude shows the name' }), /names an AI tool/],
    [({ head }) => ({ head: { ...head, ref: 'claude/show-name' } }), /branch name/],
    [same, /Commit \w+ names an AI tool/, (project) => project.git('config', 'user.name', 'Claude Code')],
    [same, /"## Before and after" is missing/, (project) => project.write('page.css', 'p { color: red; }\n')],
  ];
  const textOfCommit = readOnGitHub(t, same, (project) => {
    project.write('start.js', 'start();\n');
    project.commit('Let Claude Code write the start page');
  });
  assert.match(textOfCommit.output, /Commit \w+ names an AI tool/);
  for (const [changes, pattern, prepare] of wrong) {
    const { status, output } = readOnGitHub(t, changes, prepare);
    assert.equal(status, 1, output);
    assert.match(output, pattern);
  }
});

test('reads the whole text of every new commit, and only of those', (t) => {
  const project = createProject(t, { 'start.js': 'start();\n' });
  project.commit('Initial commit');
  const base = project.git('rev-parse', 'HEAD');
  const messages = [
    'Let Claude Code write it',
    'Fix\x1eClaude wrote this',
    'Fix\x1fClaude wrote this',
    'Fix the page\n\nLonger.',
  ];
  for (const message of messages) {
    project.git('commit', '--quiet', '--no-verify', '--allow-empty', '--cleanup=verbatim', '-m', message);
  }
  const found = commitTexts(new Repository(project.folder), 'HEAD', '--not', base);
  assert.deepEqual(found.map(({ message }) => message).reverse(), messages);
  assert.deepEqual(found.map(namesAnAi).reverse(), [true, true, true, false]);
  assert.deepEqual(commitTexts(new Repository(project.folder), base, '--not', base), []);
});
