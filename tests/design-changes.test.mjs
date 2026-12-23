import assert from 'node:assert/strict';
import test from 'node:test';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { fileWithNewDesign } from '../skills/noslop-setup/templates/shared/checks/pull-request/design-changes.mjs';
import { createProject } from './temporary-project.mjs';

test('needs images only when the design has changed', (t) => {
  const page = (name, count) =>
    `export function Page() {\n  const count = ${count};\n  return (\n    <p>\n      ${name}\n    </p>\n  );\n}\n`;
  const project = createProject(t, { 'page.jsx': page('Hello there', 1), 'start.js': 'start(1);\n' });
  project.commit('Initial commit');
  const repository = new Repository(project.folder);
  const settings = { isVisible: (file) => /\.(css|jsx)$/.test(file) };
  const changedFile = (file, text) => {
    project.git('reset', '--quiet', '--hard', 'main');
    project.write(file, text);
    project.commit('Change');
    return fileWithNewDesign(repository, settings, 'main', 'HEAD');
  };
  project.git('switch', '--quiet', '--create', 'feature');
  assert.equal(changedFile('start.js', 'start(2);\n'), null);
  assert.equal(changedFile('page.jsx', page('Hello there', 2)), null);
  assert.equal(changedFile('page.jsx', page('Welcome back', 1)), 'page.jsx');
  assert.equal(changedFile('page.jsx', page('Hello there', 1).replace('<p>', '<p className="big">')), 'page.jsx');
  assert.equal(changedFile('page.css', 'p { color: red; }\n'), 'page.css');
});

function hasNewDesign(before, after) {
  const changed = [...before.map((line) => `-${line}`), ...after.map((line) => `+${line}`)].join('\n');
  const repository = { git: (_diff, option) => (option === '--name-only' ? 'page.tsx' : changed) };
  return fileWithNewDesign(repository, { isVisible: () => true }, 'main', 'HEAD') !== null;
}

test('sees the difference between new logic and a new look', () => {
  const logic = [
    [[], ['  count: number;', "  status: 'open' | 'closed';", '  user: User;']],
    [['<button onClick={save}>'], ['<button onClick={saveAll}>']],
    [['<button onClick={save}>'], ['<button onClick={() => { save({ all: true }); }}>']],
    [['<button @click="a">'], ['<button @click="b">']],
    [['<button on:click={a}>'], ['<button on:click={b}>']],
    [['<p>Hi</p>'], ['    <p>Hi</p>']],
    [[], ['import { save } from "./save";', 'const [open, setOpen] = useState(false);', 'return items.map(toRow);']],
  ];
  const design = [
    [['<p>Hi</p>'], ['<p>Hello</p>']],
    [['<p className="a">'], ['<p className="b">']],
    [[], ['  variant="primary"']],
    [[], ['  color: rgb(0, 0, 0);']],
    [[], ['  background: var(--accent);']],
    [['<Menu />'], []],
  ];
  for (const [before, after] of logic) {
    assert.equal(hasNewDesign(before, after), false, after.join('\n'));
  }
  for (const [before, after] of design) {
    assert.equal(hasNewDesign(before, after), true, after.join('\n'));
  }
});
