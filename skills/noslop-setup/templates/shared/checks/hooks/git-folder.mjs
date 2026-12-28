const DECIDES =
  /(^|[\\/])\.git[\\/]+(?:(?:worktrees|modules)[\\/]+[^\\/]+[\\/]+)?(hooks|noslop|config(\.worktree)?)([\\/]|$)/i;
const REMOVES = /^(?:rm|del|erase|mv|move|ren|chmod|unlink|truncate|remove-item|move-item|rename-item|clear-content)$/;
const WRITES = /^(?:tee|tee-object|set-content|add-content|out-file|new-item)$/;
const COPIES = /^(?:cp|copy|copy-item|ln|install|rsync)$/;
const EDITS_IN_PLACE = /^(?:-[a-zA-Z]*i|--in-place)/;
const TARGET_FOLDER = /^(?:-t|--target-directory|-Destination)$/i;

export const isGuardedInGit = (path) => DECIDES.test(path);

function targetsOfCopy(args) {
  const named = args.filter(
    (word, index) => TARGET_FOLDER.test(args[index - 1] ?? '') || /^--target-directory=/.test(word),
  );
  return [...named.map((word) => word.replace(/^--target-directory=/, '')), args.at(-1) ?? ''];
}

export function writesInGit(program, args) {
  const isAnyGuarded = args.some(isGuardedInGit);
  return (
    (isAnyGuarded && (REMOVES.test(program) || WRITES.test(program))) ||
    (isAnyGuarded && program === 'sed' && args.some((word) => EDITS_IN_PLACE.test(word))) ||
    (COPIES.test(program) && targetsOfCopy(args).some(isGuardedInGit))
  );
}
