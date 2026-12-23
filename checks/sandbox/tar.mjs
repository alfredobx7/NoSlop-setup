import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';

const BLOCK = 512;
const LONGEST_NAME = 100;
const FILE = '0';
const LINK = '2';
const LONG_LINK = 'K';
const LONG_NAME = 'L';
const MAY_BE_STARTED = 0o755;

export const isRealFile = (path) => Boolean(lstatSync(path, { throwIfNoEntry: false })?.isFile());

const octal = (value, length) => `${value.toString(8).padStart(length - 1, '0')}\0`;

function header(name, type, size, { mode = MAY_BE_STARTED, seconds = 0, leadsTo = '' } = {}) {
  const block = Buffer.alloc(BLOCK);
  const put = (value, offset, length) => Buffer.from(value).copy(block, offset, 0, length);
  put(name, 0, LONGEST_NAME);
  put(octal(mode, 8), 100, 8);
  put(octal(0, 8), 108, 8);
  put(octal(0, 8), 116, 8);
  put(octal(size, 12), 124, 12);
  put(octal(seconds, 12), 136, 12);
  put(' '.repeat(8), 148, 8);
  put(type, 156, 1);
  put(leadsTo, 157, LONGEST_NAME);
  put('ustar  \0', 257, 8);
  const sum = block.reduce((total, byte) => total + byte, 0);
  put(`${octal(sum, 7)} `, 148, 8);
  return block;
}

const filler = (size) => Buffer.alloc((BLOCK - (size % BLOCK)) % BLOCK);

function long(value, type) {
  const content = Buffer.from(`${value}\0`);
  return content.length <= LONGEST_NAME
    ? []
    : [header('././@LongLink', type, content.length), content, filler(content.length)];
}

function entry(folder, file, change) {
  const path = join(folder, file);
  const found = lstatSync(path, { throwIfNoEntry: false });
  if (!found?.isFile() && !found?.isSymbolicLink()) {
    return [];
  }
  const name = `./${file}`;
  const leadsTo = found.isSymbolicLink() ? readlinkSync(path).replaceAll('\\', '/') : '';
  const content = leadsTo ? Buffer.alloc(0) : change(file, readFileSync(path));
  const mode = process.platform === 'win32' ? MAY_BE_STARTED : found.mode & 0o777;
  const about = { mode, leadsTo, seconds: Math.max(0, Math.floor(found.mtimeMs / 1000)) };
  return [
    ...long(leadsTo, LONG_LINK),
    ...long(name, LONG_NAME),
    header(name, leadsTo ? LINK : FILE, content.length, about),
    content,
    filler(content.length),
  ];
}

export function* tarOf(folder, files, change = (_file, content) => content) {
  for (const file of files) {
    yield* entry(folder, file, change).filter(({ length }) => length > 0);
  }
  yield Buffer.alloc(BLOCK * 2);
}
