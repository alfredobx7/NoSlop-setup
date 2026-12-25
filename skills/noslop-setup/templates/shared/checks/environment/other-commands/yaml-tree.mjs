import { Unreadable } from '../text-files.mjs';
import { inlineValue, stop } from './yaml-inline.mjs';

const EMPTY = /^\s*(?:#.*)?$/;
const ITEM = /^-(?:\s|$)/;
const PAIR = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s"'?:,[\]{}#&*!|>%@`-](?:[^:\s]|:(?=\S)|\s(?!#))*):(?:\s+(.*))?$/s;
const BLOCK = /^([|>])[-+]?(?:\s+#.*)?$/;
const COMMENT = /\s#/;

const indentOf = (line) => /^ */.exec(line)[0].length;

export function straighten(lines) {
  const indent = /^\s*/.exec(lines.find((line) => line.trim() !== '') ?? '')[0].length;
  return lines
    .map((line) => line.slice(indent))
    .join('\n')
    .trim();
}

class YamlTree {
  constructor(text) {
    this.lines = text.split(/\r?\n/).map((line) => line.trimEnd());
    this.at = 0;
  }

  next() {
    while (this.at < this.lines.length && EMPTY.test(this.lines[this.at])) {
      this.at += 1;
    }
    if (this.at >= this.lines.length) {
      return null;
    }
    const line = this.lines[this.at];
    const indent = indentOf(line);
    return line[indent] === '\t' ? stop() : { indent, text: line.slice(indent) };
  }

  whole() {
    if (this.next()?.text === '---') {
      this.at += 1;
    }
    const value = this.valueInside(-1);
    return this.next() ? stop() : value;
  }

  valueInside(parent) {
    const line = this.next();
    if (!line || line.indent <= parent) {
      return null;
    }
    if (ITEM.test(line.text)) {
      return this.list(line.indent);
    }
    return PAIR.test(line.text) ? this.pairs(line.indent) : this.scalar(line.text, parent);
  }

  list(indent) {
    const items = [];
    for (let line = this.next(); line?.indent === indent && ITEM.test(line.text); line = this.next()) {
      this.lines[this.at] = `${' '.repeat(indent + 1)}${line.text.slice(1)}`;
      items.push(this.valueInside(indent));
    }
    return items;
  }

  pairs(indent) {
    const found = new Map();
    for (let line = this.next(); line && line.indent >= indent; line = this.next()) {
      const [, name, rest = ''] = (line.indent === indent && PAIR.exec(line.text)) || stop();
      const key = inlineValue(name.trimEnd());
      if (found.has(key)) {
        stop();
      }
      found.set(key, EMPTY.test(rest) ? this.valueBelow(indent) : this.scalar(rest, indent));
    }
    return Object.fromEntries(found);
  }

  valueBelow(indent) {
    this.at += 1;
    const line = this.next();
    return line?.indent === indent && ITEM.test(line.text) ? this.list(indent) : this.valueInside(indent);
  }

  scalar(first, parent) {
    this.at += 1;
    const sign = BLOCK.exec(first)?.[1];
    if (sign) {
      return this.block(sign, parent);
    }
    const parts = [first];
    for (let start = this.at; this.next()?.indent > parent; start = this.at) {
      if (this.at !== start || COMMENT.test(parts.at(-1))) {
        stop();
      }
      parts.push(this.next().text);
      this.at += 1;
    }
    return inlineValue(parts.join(' '));
  }

  block(sign, parent) {
    const start = this.at;
    while (this.at < this.lines.length && (this.lines[this.at] === '' || indentOf(this.lines[this.at]) > parent)) {
      this.at += 1;
    }
    const lines = this.lines.slice(start, this.at);
    const filled = lines.filter((line) => line !== '').map(indentOf);
    if (filled.some((indent) => indent < filled[0])) {
      stop();
    }
    const text = straighten(lines);
    return sign === '>' ? text.replace(/^(\S.*)\n(\n*)(?=\S)/gm, (_, line, more) => `${line}${more || ' '}`) : text;
  }
}

export function parseYaml(text) {
  const tree = new YamlTree(text);
  try {
    return tree.whole();
  } catch {
    throw new Unreadable(`this page does not understand how it is written, look near line ${tree.at + 1}`);
  }
}
