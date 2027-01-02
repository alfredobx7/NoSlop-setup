import { documentsNamedForAgents, isGuide } from './named-for-agents.mjs';
import { isPlainMarkdown } from './plain-markdown.mjs';

export const TEXT_FROM = 'NOSLOP_TEXT_FROM';

const PLACE = /^(docs\/(.+\/)?)?[^/]+\.(md|markdown)$/i;
const CLOSED_FOLDER = /(^|\/)(\.[^/]*|checks|skills|agents|commands|rules|prompts|hooks)\//i;
const REMOVED = '000000';
const ORDINARY = [REMOVED, '100644'];

function changesBetween(repository, base, commit) {
  const parts = repository.rawGit({}, 'diff-tree', '-r', '--raw', '--no-renames', '--no-abbrev', '-z', base, commit);
  const entries = parts.split('\0').filter(Boolean);
  return entries.flatMap((entry, index) => {
    if (index % 2 === 1) return [];
    const [before, after] = entry.slice(1).split(' ');
    return [{ file: entries[index + 1], before, after }];
  });
}

export function isOnlyText(repository, base, commit) {
  if (!base) return false;
  const changes = changesBetween(repository, base, commit);
  const isInPlace = ({ file, before, after }) =>
    PLACE.test(file) &&
    !isGuide(file) &&
    !CLOSED_FOLDER.test(file) &&
    [before, after].every((mode) => ORDINARY.includes(mode));
  if (changes.length === 0 || !changes.every(isInPlace)) return false;
  const isPlain = ({ file, after }) => after === REMOVED || isPlainMarkdown(repository.read(commit, file) ?? '\0');
  if (!changes.every(isPlain)) return false;
  const named = [base, commit].map((revision) => documentsNamedForAgents(repository, revision));
  return !changes.some(({ file }) => named.some((files) => files.has(file)));
}

export const isTextForGatekeeper = (repository, base, commit) =>
  base !== null && process.env[TEXT_FROM] === base && isOnlyText(repository, base, commit);
