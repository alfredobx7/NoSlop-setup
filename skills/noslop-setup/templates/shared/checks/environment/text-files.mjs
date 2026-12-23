import { readFileSync } from 'node:fs';

const NOT_THERE = ['ENOENT', 'ENOTDIR'];
const REASONS = {
  ENOENT: 'it does not exist',
  ENOTDIR: 'it does not exist',
  EISDIR: 'it is a folder, not a file',
  EACCES: 'this program may not read it',
  EPERM: 'this program may not read it',
};
const WIDE_LETTERS = Buffer.from([0xff, 0xfe]);
const PLACE = /line \d+ column \d+/;
const COMMENTS = /("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
const LAST_COMMAS = /("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g;

export class Unreadable extends Error {}

function tryToRead(path) {
  try {
    const bytes = readFileSync(path);
    return { text: bytes.toString(bytes.subarray(0, 2).equals(WIDE_LETTERS) ? 'utf16le' : 'utf8') };
  } catch ({ code }) {
    return { code };
  }
}

export function readText(path) {
  const { text, code } = tryToRead(path);
  if (code) {
    throw new Unreadable(REASONS[code] ?? `the computer answered ${code}`);
  }
  return text.replace(/^\uFEFF/, '');
}

export const readTextIfThere = (path) => (NOT_THERE.includes(tryToRead(path).code) ? null : readText(path));

export function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    const place = PLACE.exec(error.message)?.[0];
    throw new Unreadable(`it is not valid JSON${place ? `, look at ${place}` : ''}`);
  }
}

export const parseJsonWithComments = (text) =>
  parseJson(text.replace(COMMENTS, (_, kept = '') => kept).replace(LAST_COMMAS, (_, kept = '') => kept));

export const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export const asObject = (value) => (isObject(value) ? value : {});

export function readObject(path, parse = parseJson) {
  const text = readTextIfThere(path);
  const value = text === null ? null : parse(text);
  if (value !== null && !isObject(value)) {
    throw new Unreadable('it does not hold an object');
  }
  return value;
}
