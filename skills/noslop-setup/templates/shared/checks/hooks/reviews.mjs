import { join } from 'node:path';
import { readJson, writeWhole } from '../files.mjs';

const fileFor = (repository, tree) => join(repository.commonFolder, 'noslop', 'reviews', `${tree}.json`);

export const saveReview = (repository, tree, found) =>
  writeWhole(fileFor(repository, tree), `${JSON.stringify({ found, at: new Date().toISOString() })}\n`);

export const isReviewed = (repository, tree) =>
  tree === repository.treeOf('HEAD') || readJson(fileFor(repository, tree)) !== null;
