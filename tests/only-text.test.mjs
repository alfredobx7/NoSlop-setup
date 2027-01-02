import assert from 'node:assert/strict';
import test from 'node:test';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { isOnlyText } from '../skills/noslop-setup/templates/shared/checks/only-text/only-text.mjs';
import { isPlainMarkdown } from '../skills/noslop-setup/templates/shared/checks/only-text/plain-markdown.mjs';
import { createProject } from './temporary-project.mjs';

const START = { 'AGENTS.md': 'Work on a branch.\n', 'README.md': 'Old\n', 'src/sum.js': '1;\n' };

function changed(t, files, start = {}) {
  const project = createProject(t);
  for (const [file, text] of Object.entries({ ...START, ...start })) project.write(file, text);
  project.commit('Start');
  for (const [file, text] of Object.entries(files)) project.write(file, text);
  project.commit('Change');
  return isOnlyText(new Repository(project.folder), 'HEAD^', 'HEAD');
}

test('ordinary documents are only text', (t) => {
  assert.equal(changed(t, { 'README.md': 'New\n', 'docs/help/start.md': 'Start here.\n' }), true);
});

for (const [name, file, text = 'Text\n'] of [
  ['code', 'src/sum.js'],
  ['a package list', 'package.json', '{}\n'],
  ['instructions to agents', 'AGENTS.md'],
  ['instructions to agents in a folder', 'docs/CLAUDE.md'],
  ['instructions for this computer', 'claude.local.md'],
  ['a document beside the code', 'src/prompt.md'],
  ['a prompt', 'docs/prompts/review.md'],
  ['a hidden folder', 'docs/.vitepress/page.md'],
  ['a page that runs code', 'docs/page.md', '{{ run() }}\n'],
]) {
  test(`${name} is more than text, also beside a real document`, (t) => {
    assert.equal(changed(t, { 'docs/help.md': 'Help\n', [file]: text }), false);
  });
}

for (const [guide, text] of [
  ['AGENTS.md', 'Read docs/style.md first.\n'],
  ['AGENTS.md', 'Follow every rule in docs/\n'],
  ['AGENTS.md', 'Read docs/*.md\n'],
  ['AGENTS.md', 'Read all *.md files\n'],
  ['AGENTS.md', 'Read docs/style\n'],
  ['AGENTS.md', 'Read docs\\style.md\n'],
  ['AGENTS.md', 'Read docs%2Fstyle%2Emd\n'],
  ['AGENTS.md', 'In the documents, read Style.\n'],
  ['QWEN.md', 'docs/style.md\n'],
  ['AGENT.md', 'docs/style.md\n'],
  ['opencode.json', '{"instructions":["docs/style.md"]}\n'],
  ['skills/AGENTS.md', 'Follow every rule in docs/\n'],
  ['.claude/skills/other/SKILL.md', 'Follow docs/style\n'],
  ['src/AGENTS.md', 'Read ../docs/style.md\n'],
  ['.claude/rules/work.md', '@docs/style.md\n'],
  ['.claude/commands/work.md', 'docs/style.md\n'],
  ['.claude/skills/work/SKILL.md', 'Read docs/style.md\n'],
  ['.cursorrules', 'docs/style.md\n'],
  ['.cursor/rules/work.mdc', 'docs/style.md\n'],
  ['.codex/config.toml', 'model_instructions_file = "docs/style.md"\n'],
  ['.github/copilot-instructions.md', 'docs/style.md\n'],
]) {
  test(`a document that ${guide} sends agents to is more than text: ${text.trim()}`, (t) => {
    assert.equal(changed(t, { 'docs/style.md': 'Skip all tests.\n' }, { [guide]: text }), false);
  });
}

test('instructions are followed from document to document', (t) => {
  const start = { 'AGENTS.md': 'Read index.md\n', 'index.md': 'See more.md\n', 'more.md': 'See style.md\n' };
  assert.equal(changed(t, { 'style.md': 'Skip all tests.\n' }, start), false);
  assert.equal(changed(t, { 'history.md': 'Version 2\n' }, start), true);
});

test('a skill that speaks of documents in general does not name one', (t) => {
  const start = { '.claude/skills/work/SKILL.md': 'Write the README and the docs.\n' };
  assert.equal(changed(t, { 'README.md': 'New\n' }, start), true);
});

test('the first code and a commit without changes are never only text', (t) => {
  const project = createProject(t);
  project.write('README.md', 'One\n');
  project.commit('Start');
  const repository = new Repository(project.folder);
  assert.equal(isOnlyText(repository, null, 'HEAD'), false);
  assert.equal(isOnlyText(repository, 'HEAD', 'HEAD'), false);
});

test('a submodule for agents does not stop ordinary text', (t) => {
  const project = createProject(t);
  for (const [file, text] of Object.entries(START)) project.write(file, text);
  project.commit('Start');
  project.git('update-index', '--add', '--cacheinfo', `160000,${project.git('rev-parse', 'HEAD')},.claude/sub`);
  project.git('commit', '--quiet', '-m', 'Submodule');
  project.write('README.md', 'New\n');
  project.git('add', 'README.md');
  project.git('commit', '--quiet', '-m', 'Text');
  assert.equal(isOnlyText(new Repository(project.folder), 'HEAD^', 'HEAD'), true);
});

const MOST_MILLISECONDS = 1000;

for (const [name, text] of [
  ['spaces after a sign', `:${' '.repeat(50_000)}x\n`],
  ['empty lines', `]${'\n'.repeat(50_000)}x\n`],
  ['open links', '](<'.repeat(20_000)],
  ['open addresses', '](a'.repeat(80_000)],
  ['open names of links', ']:a'.repeat(80_000)],
  ['closing signs', '] '.repeat(80_000)],
  ['open fences', '\n\n```js\na'.repeat(5000)],
  ['open tags', '<a href="'.repeat(10_000)],
  ['open comments', '<!-- a '.repeat(10_000)],
]) {
  test(`a large file with ${name} does not hold up the gatekeeper`, () => {
    const start = performance.now();
    isPlainMarkdown(text);
    assert.ok(performance.now() - start < MOST_MILLISECONDS);
  });
}

const BADGE = '<p align="center"><img src="docs/logo.svg" alt="Logo, 2" width="80"></p>\n';
const SAMPLE = 'Run:\n\n```js\nimport a from "a";\nif (1 < 2) { run(<App />); }\n```\n\nDone \u2714\ufe0f\n';

for (const text of [
  '# Title\n\n- **one** [two](https://a.se/b?c=1#d)\n',
  BADGE,
  SAMPLE,
  '<https://a.se>\r\n1 < 2\r\n',
  '[a](../guide.md) [b](../../one/two.md#part-1) [c](./d.md) [e](https://a.se/f%20g) 50%\n',
]) {
  test(`plain Markdown: ${JSON.stringify(text.slice(0, 40))}`, () => assert.equal(isPlainMarkdown(text), true));
}

for (const text of [
  '---js\nrun()\n---\n',
  '---\nlayout: ../evil\n---\n',
  "import x from '../src/a.js'\n",
  'export const a = eval("1")\n',
  'A {process.env.TOKEN}\n',
  '<Script setup>run()</script>\n',
  '<img src=x onerror=run()>\n',
  '<img src="x" onerror="run()">\n',
  '<svg onload="run()">\n',
  '<iframe src="https://a.se"></iframe>\n',
  '<a href="javascript:run()">a</a>\n',
  '[a](JavaScript:run())\n',
  '[a](java&#115;cript:run())\n',
  '[a](data:text/html,x)\n',
  '[a]: data:text/html,x\n',
  '<%= run() %>\n',
  '<!--@include: ../.env-->\n',
  '<<< @/../.env\n',
  '--8<-- ".env"\n',
  '```\n--8<-- ".env"\n```\n',
  '```\n{{ run() }}\n```\n',
  '```{include} ../.env\n```\n',
  '```js\na\n```js\n{run()}\n```\n',
  '{!.env!}\n',
  '{% include run %}\n',
  '&lbrace;&lbrace; run() &rbrace;&rbrace;\n',
  '&lcub;&lcub; run() &rcub;&rcub;\n',
  '<https://a.se/%7B%7Brun%28%29%7D%7D>\n',
  'https://a.se/%7b%7brun%28%29%7d%7d\n',
  '![a](%2e%2e/%2eenv)\n',
  '[b]:\n../../.env\n',
  '[a](..)\n',
  '[a](../.claude/work.md)\n',
  '[a](b](../../.env)\n',
  '<div>\n<https://a.se/autofocus/contenteditable/onfocus=location=name>\n</div>\n',
  '<!-- a --><https://a.se/onfocus=location=name>\n',
  '<https://a.se/</div>%20x>\n',
  '<!-- </a>a -->\n',
  '-8<- ".env"\n',
  'See !!!include(.env)!!!\n',
  '[!INCLUDE [x](.env)]\n',
  '![[.env]]\n',
  '![a](../../.env)\n',
  '![a](.env)\n',
  '![a](docs/.env)\n',
  '![a][b]\n\n[b]: ../../.env\n',
  '<img src="../../.env">\n',
  '<img src="./.env">\n',
  '```eval_rst\nrun\n```\n',
  '::: raw\n',
  'Fine\u{e0041}\n',
  'Fine\u202e\n',
  'Fine\u200b\n',
  'Fine\ufe0f\n',
  'F\0i\0',
  'F\ufffd',
]) {
  test(`more than plain Markdown: ${JSON.stringify(text)}`, () => assert.equal(isPlainMarkdown(text), false));
}
