import { Unreadable } from './text-files.mjs';

const PAGE_LINE = /^---(?:[ \t].*)?\r?$/m;
const PAIR = /^([\w-]+)\s*:(?:[ \t]+(.*))?$/;
const BLOCK = /^([|>])[-+\d]*\s*(?:#.*)?$/;
const COMMENT = /(^|\s)#.*$/;
const ITEM = /^\s*-\s+(.+)$/;

const indentOf = (line) => /^ */.exec(line)[0].length;

function plainText(text) {
  const trimmed = text.trim();
  const quoted = /^(["'])(.*)\1\s*(?:#.*)?$/s.exec(trimmed);
  if (!quoted) {
    return trimmed.replace(COMMENT, '').trim();
  }
  const [, sign, inside] = quoted;
  return sign === "'" ? inside.replaceAll("''", "'") : inside.replace(/\\(["\\])/g, '$1').replaceAll('\\n', '\n');
}

function blockText(sign, lines) {
  const indents = lines.filter((line) => line.trim() !== '').map(indentOf);
  const straight = lines.map((line) => line.slice(Math.min(...indents))).join('\n');
  return (sign === '>' ? straight.replace(/([^\n])\n(?=[^\s\n])/g, '$1 ') : straight).trim();
}

function scalarOrList(first, lines) {
  const block = BLOCK.exec(first);
  if (block) {
    return blockText(block[1], lines);
  }
  const kept = lines.filter((line) => line.replace(COMMENT, '').trim() !== '');
  if (first.startsWith('[')) {
    const inside = /^\[([\s\S]*)\]/.exec([first, ...kept].join(' '))?.[1];
    return inside === undefined ? null : inside.split(',').map(plainText).filter(Boolean);
  }
  if (first === '' && kept.length > 0) {
    const items = kept.map((line) => ITEM.exec(line)?.[1]);
    return items.every(Boolean) ? items.map(plainText) : null;
  }
  return plainText([first, ...kept.map((line) => line.trim())].join(' '));
}

function pageOf(text) {
  const pairs = [];
  for (const line of text.split(/\r?\n/)) {
    const [, key, first = ''] = PAIR.exec(line) ?? [];
    if (key) {
      pairs.push({ key, first: first.replace(/^#.*$/, '').trim(), lines: [] });
    } else if (pairs.length > 0) {
      pairs.at(-1).lines.push(line);
    } else if (line.replace(COMMENT, '').trim() !== '') {
      throw new Unreadable('this page does not understand how it is written');
    }
  }
  return Object.fromEntries(pairs.map(({ key, first, lines }) => [key, scalarOrList(first, lines)]));
}

export const parseYamlPages = (text) =>
  text
    .split(PAGE_LINE)
    .map(pageOf)
    .filter((page) => Object.keys(page).length > 0);
