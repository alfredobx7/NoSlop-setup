import { CHANGED, NEW, ofKind, UNUSED, UNUSED_CHANGED, UPDATE } from './compare.mjs';

const MOST_NAMES = 5;
const GROUPS = [
  { kind: NEW, title: 'New files' },
  { kind: UPDATE, title: 'Files to update, you have not changed them' },
  { kind: UNUSED, title: 'Files to remove, they are not used any more and you have not changed them' },
  { kind: CHANGED, title: 'Files that you changed or deleted', isYours: true },
  { kind: UNUSED_CHANGED, title: 'Files that you changed, and that are not used any more', isYours: true },
];

function describeGroup(entries, { kind, title, isYours }) {
  const files = ofKind(entries, kind).map(({ file, current }) =>
    current === null && isYours ? `${file} (deleted)` : file,
  );
  if (files.length === 0) {
    return [];
  }
  const shown = isYours || kind === UNUSED ? files : files.slice(0, MOST_NAMES);
  const more = files.length - shown.length;
  return [
    `  ${title}: ${files.length}`,
    ...shown.map((file) => `    ${file}`),
    ...(more > 0 ? [`    and ${more} more`] : []),
  ];
}

export const describeList = ({ folder, entries }) =>
  entries.every(({ kind }) => kind === NEW)
    ? `${folder}/ (${entries.length} new files)`
    : [`${folder}/`, ...GROUPS.flatMap((group) => describeGroup(entries, group))].join('\n');

export const hasYours = (looks) => looks.some(({ entries }) => ofKind(entries, CHANGED, UNUSED_CHANGED).length > 0);
