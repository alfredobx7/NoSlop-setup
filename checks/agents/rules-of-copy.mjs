import { isDeepStrictEqual } from 'node:util';
import { changesBetween, readTree } from '../gatekeeper/git-data.mjs';

export const planOfMove = (folder) => `${folder}.move.json`;

export const provenCommit = ({ draft }, commit) => draft?.proven ?? commit;

export function rulesIn(repository, setupCommit) {
  const all = readTree(repository, setupCommit);
  return changesBetween(readTree(repository, `${setupCommit}^1`), all).map((path) => [path, all.get(path)]);
}

export const hasSameRules = (repository, one, other) =>
  isDeepStrictEqual(rulesIn(repository, one), rulesIn(repository, other));
