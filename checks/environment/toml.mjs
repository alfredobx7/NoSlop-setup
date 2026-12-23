import { Unreadable } from './text-files.mjs';

const BLANK = /(?:[ \t\r\n]|#[^\n]*)*/y;
const SPACE = /[ \t]*/y;
const LINE_END = /[ \t]*(?:#[^\n]*)?(?:\r?\n|$)/y;
const BARE_KEY = /[\w-]+/y;
const LONG_TEXT = /"""(?:\\[\s\S]|(?!""")[^\\])*"{3,5}/y;
const LONG_PLAIN_TEXT = /'''(?:(?!''')[\s\S])*'{3,5}/y;
const TEXT = /"(?:\\.|[^"\\\n])*"/y;
const PLAIN_TEXT = /'[^'\n]*'/y;
const OTHER = /[^\s,\]}#]+(?: \d{2}:[\d:.+Z-]+)?/y;
const NUMBER = /^[+-]?\d[\d_]*(\.\d[\d_]*)?$/;
const DATE_OR_WORD =
  /^(?:\d{4}-\d{2}-\d{2}(?:[Tt ]\d{2}:.*)?|\d{2}:\d{2}.*|[+-]?(?:inf|nan)|0[xob][\da-fA-F_]+|[+-]?\d[\d_]*(?:\.[\d_]+)?[eE][+-]?\d[\d_]*)$/;
const WORDS = { true: true, false: false };

const newTable = () => Object.create(null);

function plainText(text) {
  try {
    return JSON.parse(`"${text}"`);
  } catch {
    return text;
  }
}

class Reader {
  constructor(text) {
    this.text = text;
    this.at = 0;
    this.named = new WeakSet();
  }

  take(pattern) {
    pattern.lastIndex = this.at;
    const found = pattern.exec(this.text)?.[0] ?? null;
    this.at += found?.length ?? 0;
    return found;
  }

  startsWith(sign) {
    return this.text.startsWith(sign, this.at);
  }

  expect(sign) {
    this.take(SPACE);
    this.at += this.startsWith(sign) ? sign.length : this.stop();
  }

  stop() {
    throw new Unreadable(`this page does not understand line ${this.text.slice(0, this.at).split('\n').length}`);
  }

  string() {
    const long = this.take(LONG_TEXT) ?? this.take(LONG_PLAIN_TEXT);
    if (long) {
      return long.slice(3, -3).replace(/^\r?\n/, '');
    }
    const text = this.take(TEXT);
    return text === null ? (this.take(PLAIN_TEXT)?.slice(1, -1) ?? null) : plainText(text.slice(1, -1));
  }

  key() {
    this.take(SPACE);
    const key = this.string() ?? this.take(BARE_KEY) ?? this.stop();
    this.take(SPACE);
    return key;
  }

  path() {
    const keys = [this.key()];
    while (this.startsWith('.')) {
      this.expect('.');
      keys.push(this.key());
    }
    return keys;
  }

  enter(table, key) {
    table[key] ??= newTable();
    const found = Array.isArray(table[key]) ? table[key].at(-1) : table[key];
    return found !== null && typeof found === 'object' ? found : this.stop();
  }

  pair(table) {
    const path = this.path();
    const last = path.pop();
    this.expect('=');
    this.take(SPACE);
    const inner = path.reduce((outer, key) => this.enter(outer, key), table);
    inner[last] = last in inner ? this.stop() : this.value();
    return table;
  }

  value() {
    if (this.startsWith('[')) {
      return this.items(']', [], (list) => list.push(this.value()));
    }
    if (this.startsWith('{')) {
      return this.items('}', newTable(), (table) => this.pair(table));
    }
    return this.string() ?? this.other();
  }

  other() {
    const text = this.take(OTHER) ?? this.stop();
    if (NUMBER.test(text)) {
      return Number(text.replaceAll('_', ''));
    }
    return WORDS[text] ?? (DATE_OR_WORD.test(text) ? text : this.stop());
  }

  items(end, found, readOne) {
    this.at += 1;
    this.take(BLANK);
    while (!this.startsWith(end)) {
      readOne(found);
      this.take(BLANK);
      if (!this.startsWith(end)) {
        this.expect(',');
        this.take(BLANK);
      }
    }
    this.at += 1;
    return found;
  }

  header(root) {
    const [start, end] = this.startsWith('[[') ? ['[[', ']]'] : ['[', ']'];
    this.expect(start);
    const path = this.path();
    this.expect(end);
    const last = path.pop();
    const parent = path.reduce((inner, key) => this.enter(inner, key), root);
    if (start === '[') {
      const table = this.enter(parent, last);
      if (Array.isArray(parent[last]) || this.named.has(table)) {
        this.stop();
      }
      this.named.add(table);
      return table;
    }
    parent[last] = [...(Array.isArray(parent[last]) ? parent[last] : []), newTable()];
    return parent[last].at(-1);
  }
}

export function parseToml(text) {
  const reader = new Reader(text);
  const root = newTable();
  let table = root;
  reader.take(BLANK);
  while (reader.at < text.length) {
    table = reader.startsWith('[') ? reader.header(root) : reader.pair(table);
    if (reader.take(LINE_END) === null) {
      reader.stop();
    }
    reader.take(BLANK);
  }
  return root;
}
