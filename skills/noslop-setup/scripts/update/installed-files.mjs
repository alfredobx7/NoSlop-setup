import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { checkPlaces, writeInside } from '../stay-inside.mjs';
import { CHANGED, compare, NEW, ofKind, SAME, UNUSED, UNUSED_CHANGED, UPDATE } from './compare.mjs';
import { fingerprintOf, LIST, readFingerprints, writeFingerprints } from './fingerprints.mjs';

export const KEEP = 'keep';
export const REPLACE = 'replace';
const COPIES = '.checks/updates';

const readIn = (project, file) => (existsSync(join(project, file)) ? readFileSync(join(project, file)) : null);

export function readList(project, folder) {
  const bytes = readIn(project, `${folder}/${LIST}`);
  return bytes === null ? null : readFingerprints(bytes.toString('utf8'));
}

export function lookAt({ project, folder, next, older }) {
  const list = readList(project, folder);
  const known = list?.known ?? older;
  const kept = list?.kept ?? new Set();
  checkPlaces(
    project,
    [...next.map(({ file }) => file), ...known.keys(), LIST].map((file) => `${folder}/${file}`),
  );
  const read = (file) => readIn(project, `${folder}/${file}`);
  return {
    project,
    folder,
    known,
    kept,
    hasList: list !== null,
    entries: compare({ next, known, isListed: list !== null, read }),
  };
}

const isSettled = (kept) => (entry) => entry.kind === SAME || (kept.has(entry.file) && !entry.hasNews);

export const isUpToDate = ({ entries, kept }, choice) =>
  entries.every(choice === REPLACE ? ({ kind }) => kind === SAME : isSettled(kept));
export const keptIn = (looks) => looks.reduce((sum, { entries }) => sum + ofKind(entries, CHANGED).length, 0);
export const onlyAdds = ({ entries }) => entries.every(({ kind }) => [SAME, NEW].includes(kind));

const isSame = (one, two) => (one === null || two === null ? one === two : one.equals(two));

function stopWhenOutdated({ project, folder, entries }) {
  const other = entries.find(({ file, current }) => !isSame(readIn(project, `${folder}/${file}`), current));
  if (other) {
    throw new Error(`${folder}/${other.file} changed after the list was made. Nothing was changed. Run this again.`);
  }
}

function copiesOf({ folder, entries }, choice, stamp) {
  const isNeeded =
    choice === REPLACE ? ({ current }) => current !== null : ({ text, hasNews }) => text !== null && hasNews;
  return ofKind(entries, CHANGED, UNUSED_CHANGED)
    .filter(isNeeded)
    .map(({ file, text, current }) =>
      choice === REPLACE
        ? { file: `${COPIES}/${stamp}/yours/${folder}/${file}`, text: current }
        : { file: `${COPIES}/${stamp}/new/${folder}/${file}`, text },
    );
}

function listAfter({ known, entries }, choice) {
  const isKept = ({ kind }) => kind === CHANGED && choice === KEEP;
  const printsAfter = (entry) => [
    ...new Set([...(isKept(entry) ? (known.get(entry.file) ?? []) : []), fingerprintOf(entry.text)]),
  ];
  const wanted = entries.filter(({ text }) => text !== null);
  return writeFingerprints({
    known: new Map(wanted.map((entry) => [entry.file, printsAfter(entry)])),
    kept: new Set(wanted.filter(isKept).map(({ file }) => file)),
  });
}

export function applyChoice(looks, choice) {
  looks.forEach(stopWhenOutdated);
  const stamp = new Date().toISOString().replaceAll(/[:.]/g, '-');
  const copies = looks.flatMap((look) => copiesOf(look, choice, stamp));
  if (copies.length > 0) {
    writeInside(looks[0].project, [{ file: '.checks/.gitignore', text: '*\n' }, ...copies]);
  }
  for (const look of looks) {
    const { project, folder, entries } = look;
    const inFolder = ({ file, text }) => ({ file: `${folder}/${file}`, text });
    const isReplaced = choice === REPLACE;
    writeInside(project, ofKind(entries, NEW, UPDATE, ...(isReplaced ? [CHANGED] : [])).map(inFolder));
    for (const { file } of ofKind(entries, UNUSED, ...(isReplaced ? [UNUSED_CHANGED] : []))) {
      rmSync(join(project, folder, file), { force: true });
    }
    writeInside(project, [inFolder({ file: LIST, text: listAfter(look, choice) })]);
  }
  return copies.length > 0 ? `${COPIES}/${stamp}` : null;
}

function listFromBefore(project, folder, older) {
  const isThere = ([file]) => existsSync(join(project, folder, file));
  return { known: new Map([...older].filter(isThere)), kept: new Set() };
}

export function addToList({ project, folder, next, older }) {
  const list = readList(project, folder) ?? listFromBefore(project, folder, older);
  for (const { file, text } of next) {
    const current = readIn(project, `${folder}/${file}`);
    if (current !== null && fingerprintOf(current) === fingerprintOf(text)) {
      list.known.set(file, [fingerprintOf(text)]);
      list.kept.delete(file);
    }
  }
  writeInside(project, [{ file: `${folder}/${LIST}`, text: writeFingerprints(list) }]);
}
