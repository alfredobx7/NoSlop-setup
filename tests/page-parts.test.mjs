import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { renderEmptyPage } from '../skills/noslop-setup/templates/shared/checks/log-page/page.mjs';

const PAGE = fileURLToPath(new URL('../skills/noslop-setup/templates/shared/checks/log-page', import.meta.url));
const PARTS = ['about-check', 'navigation', 'sections', 'toolbar', 'verdict'];
const MOST_LINES = 200;

const styleFiles = () =>
  readdirSync(PAGE, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.css'))
    .map((entry) => join(entry.parentPath, entry.name));

test('every part of the page has a folder with its own code and style', () => {
  for (const part of PARTS) {
    for (const ending of ['mjs', 'css']) {
      assert.ok(existsSync(join(PAGE, part, `${part}.${ending}`)), `log-page/${part}/${part}.${ending} is missing`);
    }
  }
});

test('the page uses every style file, and none of them is long', () => {
  const text = renderEmptyPage('shop');
  for (const file of styleFiles()) {
    const style = readFileSync(file, 'utf8');
    assert.ok(text.includes(style.trim()), `${file} is not on the page: add it to STYLES in log-page/page.mjs`);
    const lines = style.trimEnd().split('\n').length;
    assert.ok(
      lines <= MOST_LINES,
      `${file} has ${lines} lines: move the style of each part to the folder of that part`,
    );
  }
});

test('a row that the search hides is hidden, also when its own style shows it', () => {
  assert.match(renderEmptyPage('shop'), /\.row\[hidden\] \{\s*display: none;/);
});
