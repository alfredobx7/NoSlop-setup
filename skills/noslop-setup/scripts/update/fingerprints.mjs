import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const LIST = 'noslop-files.txt';
const ABOUT =
  '# The fingerprint of every file that NoSlop installed here. An update reads them to see which files you have changed, and never overwrites those without a yes.';
const LINE = /^([0-9a-f]{64}|kept) {2}(\S.*)$/;
const LEADS_OUT = /^\/|\/\/|[\\:]|(^|\/)\.\.?(\/|$)/;

export function fingerprintOf(content) {
  const everyByte = Buffer.from(content).toString('latin1').replaceAll('\r\n', '\n');
  return createHash('sha256').update(everyByte, 'latin1').digest('hex');
}

export function readFingerprints(text) {
  const known = new Map();
  const kept = new Set();
  for (const line of text.split(/\r?\n/)) {
    const [, mark, file] = LINE.exec(line) ?? [];
    if (!file || LEADS_OUT.test(file)) {
      continue;
    }
    if (mark === 'kept') {
      kept.add(file);
    } else {
      known.set(file, [...(known.get(file) ?? []), mark]);
    }
  }
  return { known, kept };
}

export function writeFingerprints({ known, kept }) {
  const lines = [
    ...[...known].flatMap(([file, prints]) => prints.map((print) => ({ file, mark: print }))),
    ...[...kept].map((file) => ({ file, mark: 'kept' })),
  ].sort((one, two) => (`${one.file} ${one.mark}` < `${two.file} ${two.mark}` ? -1 : 1));
  return `${[ABOUT, ...lines.map(({ file, mark }) => `${mark}  ${file}`)].join('\n')}\n`;
}

const readOlder = () => readFingerprints(readFileSync(new URL('older-files.txt', import.meta.url), 'utf8')).known;

export function olderFilesOf(...folders) {
  const older = new Map();
  for (const [file, prints] of readOlder()) {
    const folder = folders.find((name) => file.startsWith(name));
    if (folder !== undefined) {
      const name = file.slice(folder.length);
      older.set(name, [...(older.get(name) ?? []), ...prints]);
    }
  }
  return older;
}
