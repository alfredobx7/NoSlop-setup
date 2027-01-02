import { isDeepStrictEqual } from 'node:util';
import { changesBetween, readTree } from '../gatekeeper/git-data.mjs';
import { nameOnWindows } from '../gatekeeper/path-names.mjs';

export const planOfMove = (folder) => `${folder}.move.json`;

export const provenCommit = ({ draft }, commit) => draft?.proven ?? commit;

export function rulesIn(repository, setupCommit) {
  const all = readTree(repository, setupCommit);
  return changesBetween(readTree(repository, `${setupCommit}^1`), all).map((path) => [path, all.get(path)]);
}

const foldersOf = (path) =>
  path
    .split('/')
    .slice(0, -1)
    .map((_, index, parts) => parts.slice(0, index + 1).join('/'));

export function inTheWay(changes, rules) {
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

export const hasSameRules = (repository, one, other) =>
  isDeepStrictEqual(rulesIn(repository, one), rulesIn(repository, other));
