const OWN_SKILL = /(^|\/)\.(agents|claude)\/skills\/noslop-setup(\/|$)/;
const UNTRACKED = '??';
const MOST_NAMES = 5;

const changesIn = (repository) =>
  repository
    .rawGit({}, 'status', '--porcelain', '--untracked-files=all', '--no-renames', '-z')
    .split('\0')
    .filter(Boolean)
    .map((line) => ({ isUntracked: line.startsWith(UNTRACKED), file: line.slice(3) }));

export const unsavedFiles = (repository) =>
  changesIn(repository)
    .map(({ file }) => file)
    .filter((file) => !OWN_SKILL.test(file));

export const filesNotInCommit = (repository) =>
  changesIn(repository)
    .filter(({ isUntracked, file }) => !(isUntracked && OWN_SKILL.test(file)))
    .map(({ file }) => file);

export function nameFiles(files) {
  const more = files.length - MOST_NAMES;
  return `${files.slice(0, MOST_NAMES).join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
}
