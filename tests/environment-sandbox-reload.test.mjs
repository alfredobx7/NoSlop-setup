import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createContext, runInContext } from 'node:vm';

const CHECKS = new URL('../skills/noslop-setup/templates/shared/checks/', import.meta.url);
const scriptAt = (path) => readFileSync(new URL(path, CHECKS), 'utf8');
const SCRIPTS = ['log-page/toolbar/toolbar.js', 'environment/sandbox/running/reload-on-return.js'].map(scriptAt);

const element = (more = {}) => {
  const listeners = {};
  return {
    dataset: {},
    value: '',
    checked: false,
    hidden: false,
    addEventListener: (type, listener) => {
      listeners[type] = listener;
    },
    dispatchEvent: ({ type }) => listeners[type]?.(),
    ...more,
  };
};

const headingOf = (title) => ({
  classList: { contains: (name) => name === 'group' },
  querySelector: () => ({ textContent: title }),
});

function rowIn(previousElementSibling, name, open, key) {
  return {
    previousElementSibling,
    classList: { contains: () => false },
    closest: () => ({ id: 'sandbox' }),
    matches: () => true,
    querySelector: () => ({ textContent: name }),
    textContent: name,
    dataset: {},
    getAttribute: () => key ?? null,
    hasAttribute() {
      return this.open;
    },
    open,
    toggleAttribute(_, isOpen) {
      this.open = isOpen;
    },
  };
}

function load(groups, storage) {
  const rows = Object.entries(groups).flatMap(([title, wanted]) => {
    let previous = headingOf(title);
    return wanted.map((row) => {
      previous = rowIn(previous, ...row);
      return previous;
    });
  });
  const found = { '#search': element(), '#only-stops': element() };
  const inputs = [found['#only-stops'], found['#search']];
  const document = element({
    documentElement: element(),
    querySelector: (selector) => found[selector] ?? element(),
    querySelectorAll: (selector) => (selector === 'input' ? inputs : rows),
  });
  const context = createContext({
    document,
    sessionStorage: storage,
    location: { reload: () => {} },
    scrollTo: () => {},
    scrollY: 0,
    Event: class {
      constructor(type) {
        this.type = type;
      }
    },
  });
  for (const script of SCRIPTS) runInContext(script, context);
  const comeBack = () => {
    for (const hidden of [true, false]) {
      document.hidden = hidden;
      document.dispatchEvent({ type: 'visibilitychange' });
    }
  };
  return { rows, search: found['#search'], onlyStops: found['#only-stops'], comeBack };
}

const storageOf = (saved = new Map()) => ({
  getItem: (key) => saved.get(key) ?? null,
  setItem: (key, value) => saved.set(key, value),
  removeItem: (key) => saved.delete(key),
});

test('coming back keeps the search, the filter and which rows were open', () => {
  const storage = storageOf();
  const first = load(
    {
      Ours: [
        ['web', true],
        ['The checks', false, 'b'],
        ['The checks', true, 'c'],
      ],
      Others: [['web', false]],
    },
    storage,
  );
  first.search.value = 'web';
  first.onlyStops.checked = true;
  first.comeBack();
  const next = load(
    {
      Ours: [
        ['web', false],
        ['The checks', false, 'a'],
        ['The checks', true, 'b'],
        ['The checks', false, 'c'],
      ],
      Others: [
        ['web', true],
        ['new', true],
      ],
    },
    storage,
  );
  assert.deepEqual([next.search.value, next.onlyStops.checked], ['web', true]);
  assert.deepEqual(
    next.rows.map(({ open }) => open),
    [true, false, false, true, false, true],
  );
  assert.ok(
    next.rows.every((row) => row.hidden),
    'the filter is applied',
  );
});
