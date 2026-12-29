import { readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, writeWhole } from './files.mjs';
import { personalFingerprint } from './personal-settings.mjs';

const RECEIPTS_TO_KEEP = 100;

const folderOf = (repository) => join(repository.commonFolder, 'noslop', 'receipts');

function keepNewest(folder, limit) {
  const files = readdirSync(folder).map((name) => ({ name, changed: statSync(join(folder, name)).mtimeMs }));
  files.sort((a, b) => b.changed - a.changed || b.name.localeCompare(a.name));
  for (const { name } of files.slice(limit)) {
    rmSync(join(folder, name));
  }
}

export function saveReceipt(repository, tree, details) {
  const folder = folderOf(repository);
  writeWhole(join(folder, `${tree}.json`), `${JSON.stringify(details, null, 2)}\n`);
  keepNewest(folder, RECEIPTS_TO_KEEP);
}

export const readReceipt = (repository, tree) => readJson(join(folderOf(repository), `${tree}.json`));

export function hasReceipt(repository, revision) {
  const tree = repository.treeOf(revision);
  const receipt = tree !== null && readReceipt(repository, tree);
  return Boolean(receipt) && (receipt.personal ?? null) === personalFingerprint(repository);
}
