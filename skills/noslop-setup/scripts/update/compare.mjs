import { fingerprintOf } from './fingerprints.mjs';

export const NEW = 'new';
export const SAME = 'same';
export const UPDATE = 'update';
export const CHANGED = 'changed';
export const UNUSED = 'unused';
export const UNUSED_CHANGED = 'unused, changed';

function kindOf({ current, text, prints, isListed }) {
  if (current === null) {
    return isListed ? CHANGED : NEW;
  }
  if (fingerprintOf(current) === fingerprintOf(text)) {
    return SAME;
  }
  return prints.includes(fingerprintOf(current)) ? UPDATE : CHANGED;
}

export function compare({ next, known, isListed, read }) {
  const inNext = new Set(next.map(({ file }) => file.toLowerCase()));
  const wanted = next.map(({ file, text }) => {
    const current = read(file);
    const prints = known.get(file) ?? [];
    const kind = kindOf({ current, text, prints, isListed: isListed && prints.length > 0 });
    return { file, text, current, kind, hasNews: !prints.includes(fingerprintOf(text)) };
  });
  const unused = [...known]
    .filter(([file]) => !inNext.has(file.toLowerCase()))
    .map(([file, prints]) => ({ file, prints, current: read(file) }))
    .filter(({ current }) => current !== null)
    .map(({ file, prints, current }) => ({
      file,
      text: null,
      current,
      kind: prints.includes(fingerprintOf(current)) ? UNUSED : UNUSED_CHANGED,
      hasNews: false,
    }));
  return [...wanted, ...unused];
}

export const ofKind = (entries, ...kinds) => entries.filter(({ kind }) => kinds.includes(kind));
