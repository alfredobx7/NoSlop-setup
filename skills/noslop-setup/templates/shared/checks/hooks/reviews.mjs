import { join } from 'node:path';
import { readJson, writeWhole } from '../files.mjs';

const fileFor = (repository, tree) => join(repository.commonFolder, 'noslop', 'reviews', `${tree}.json`);

export function stagedTree(repository) {
  const index = process.env.GIT_INDEX_FILE;
  return repository.gitWith(index ? { GIT_INDEX_FILE: index } : {}, 'write-tree');
}

export const saveReview = (repository, tree, found) =>
  writeWhole(fileFor(repository, tree), `${JSON.stringify({ found, at: new Date().toISOString() })}\n`);

export const isReviewed = (repository, tree) =>
  tree === repository.treeOf('HEAD') || readJson(fileFor(repository, tree)) !== null;
