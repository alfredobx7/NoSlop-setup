import { hasSameRules, rulesIn } from '../../templates/shared/checks/agents/rules-of-copy.mjs';
import { changesBetween, readGit, readTree } from '../../templates/shared/checks/gatekeeper/git-data.mjs';
import { judgesCode } from '../../templates/shared/checks/gatekeeper/guarded-files.mjs';
import { nameOnWindows } from '../../templates/shared/checks/gatekeeper/path-names.mjs';

const MOST_SHOWN = 5;
const NO_RENAMES = ['-c', 'merge.renames=false', '-c', 'merge.directoryRenames=false'];

const foldersOf = (path) =>
  path
    .split('/')
    .slice(0, -1)
    .map((_, index, parts) => parts.slice(0, index + 1).join('/'));

function inTheWay(changes, rules) {
  const places = new Map(
    rules.flatMap(([path]) => [...foldersOf(path), path]).map((path) => [nameOnWindows(path), path]),
  );
  const files = new Set(rules.map(([path]) => nameOnWindows(path)));
  const isOnRule = (path) => [...foldersOf(path), path].some((part) => files.has(nameOnWindows(part)));
  const isOnFolder = (path) => places.has(nameOnWindows(path));
  const hasOtherCase = (path) =>
    foldersOf(path).some((folder) => (places.get(nameOnWindows(folder)) ?? folder) !== folder);
  return changes.filter((path) => isOnRule(path) || isOnFolder(path) || hasOtherCase(path));
}

function demandSameRules(repository, { main, now }, rules) {
  const changes = changesBetween(readTree(repository, `${now}^1`), readTree(repository, main));
  const found = [...new Set([...inTheWay(changes, rules), ...changes.filter(judgesCode)])];
  if (found.length > 0) {
    throw new Error(
      `Nothing was started: main has new versions of files that decide how code is judged, or that are rules of this copy: ${found.slice(0, MOST_SHOWN).join(', ')}. Only the user approves other rules. The copy stays as it was. Show the user the files. If they are right, make a new copy with flow.mjs draft --from, which keeps the answers.`,
    );
  }
}

export function layRulesOn(repository, { main, now }) {
  const rules = rulesIn(repository, now);
  demandSameRules(repository, { main, now }, rules);
  const problem = 'Nothing was started: git could not lay the rules on the newest main. The copy stays as it was.';
  const tree = readGit(repository, [...NO_RENAMES, 'merge-tree', '--write-tree', main, now], problem);
  const message = repository.git('log', '-1', '--no-show-signature', '--format=%B', now);
  const parents = ['-p', main, '-p', now];
  const commit = repository.gitWithInput(message, 'commit-tree', tree.toString().split('\n')[0], ...parents, '-F', '-');
  if (!hasSameRules(repository, now, commit)) {
    throw new Error('Nothing was started: the rules would not be the same after the move. The copy stays as it was.');
  }
  return commit;
}
