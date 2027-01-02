import assert from 'node:assert/strict';
import { symlinkSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { addChecks, createAgreedProject } from './walk-the-flow.mjs';

const PACKAGES = fileURLToPath(new URL('../node_modules', import.meta.url));

const pageWith = (content) => `<!doctype html>
<html lang="en">
  <head>
    <title>Page</title>
  </head>
  <body>
    ${content}
  </body>
</html>
`;

function createSite(t) {
  const project = createAgreedProject(t, { 'package.json': '{ "private": true }\n' }, { hooks: 'none' });
  symlinkSync(PACKAGES, join(project.folder, 'node_modules'), 'junction');
  project.write('.gitignore', 'node_modules/\n');
  project.commit('Ignore the packages');
  project.git('switch', '--quiet', '--create', 'feature');
  addChecks(project, '--tools', 'biome,biome-format,ast-grep');
  const check = (text) => {
    project.write('index.html', text);
    return project.runInProject('checks/check.mjs', '--fast');
  };
  return { project, check };
}

const STOPPED = [
  { name: 'an image without a text', content: '<img src="a.png">', says: /useAltText/ },
  { name: 'a link that runs code', content: '<a href="javascript:run()">Run</a>', says: /noScriptUrl/ },
  { name: 'eval in a script', content: '<script>eval("1")</script>', says: /noGlobalEval/ },
  { name: 'a timer in a script', content: '<script>setTimeout(run, 10)</script>', says: /[Tt]imer/ },
  { name: 'a comment', content: '<!-- the menu -->', says: /Comments are banned/ },
  { name: 'a tag that is not closed', content: '<div><p>One</p>', says: /closing|unclosed|parse/i },
];

test('a right page passes, and every kind of error in a page is stopped', async (t) => {
  const { check } = createSite(t);
  const right = check(pageWith('<p>Hello</p>'));
  assert.equal(right.status, 0, right.output);
  for (const { name, content, says } of STOPPED) {
    await t.test(name, () => {
      const { status, output } = check(pageWith(content));
      assert.equal(status, 1, output);
      assert.match(output, says);
    });
  }
});

test('a page that is not formatted is stopped, and the formatter corrects it', (t) => {
  const { project, check } = createSite(t);
  const { status, output } = check(pageWith('<p   class="a">Hello</p>'));
  assert.equal(status, 1, output);
  assert.match(output, /index\.html[\s\S]*node checks\/format\.mjs/);
  assert.equal(project.runInProject('checks/format.mjs').status, 0);
  assert.equal(project.read('index.html'), pageWith('<p class="a">Hello</p>'));
});
