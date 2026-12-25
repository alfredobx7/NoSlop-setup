import { Unreadable } from '../text-files.mjs';

const QUOTED = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*')(?:\s+#.*)?$/;
const NOT_PLAIN = /^[&*!|>%@`"'[\]{},]|^[-?:](?:\s|$)|:(?:\s|$)|\s#/;
const TOKEN =
  /\s*(?!\s)("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[[\]{},]|:(?=[\s,[\]{}]|$)|(?:[^\s,[\]{}:]|:(?=[^\s,[\]{}])|\s+(?=[^\s,[\]{}:#]))+)/y;

export const stop = () => {
  throw new Unreadable('this page does not understand how it is written');
};

function plainOrQuoted(text) {
  const quoted = QUOTED.exec(text)?.[1];
  if (quoted) {
    return quoted.startsWith('"') ? JSON.parse(quoted) : quoted.slice(1, -1).replaceAll("''", "'");
  }
  return NOT_PLAIN.test(text) ? stop() : text;
}

function tokensOf(text) {
  const tokens = [];
  TOKEN.lastIndex = 0;
  for (let at = 0; !/^\s*(?:$|(?<=\s)#)/.test(text.slice(at)); at = TOKEN.lastIndex) {
    tokens.push(TOKEN.exec(text)?.[1] ?? stop());
  }
  return tokens;
}

function itemsUntil(end, tokens, readItem) {
  const items = [];
  while (tokens[0] !== end) {
    items.push(readItem());
    if (tokens[0] !== end && tokens.shift() !== ',') {
      stop();
    }
  }
  tokens.shift();
  return items;
}

function pairIn(tokens) {
  const key = plainOrQuoted(tokens.shift() ?? stop());
  return tokens.shift() === ':' ? [key, valueIn(tokens)] : stop();
}

function valueIn(tokens) {
  const token = tokens.shift() ?? stop();
  if (token === '[') {
    return itemsUntil(']', tokens, () => valueIn(tokens));
  }
  return token === '{' ? Object.fromEntries(itemsUntil('}', tokens, () => pairIn(tokens))) : plainOrQuoted(token);
}

export function inlineValue(text) {
  if (/^[[{]/.test(text)) {
    const tokens = tokensOf(text);
    const value = valueIn(tokens);
    return tokens.length === 0 ? value : stop();
  }
  return plainOrQuoted(/^["']/.test(text) ? text : text.replace(/(?<!\s)\s+#.*$/s, ''));
}
