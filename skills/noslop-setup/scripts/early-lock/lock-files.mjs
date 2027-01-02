import { existsSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson, writeWhole } from '../../templates/shared/checks/files.mjs';

const SCRIPTS = dirname(dirname(fileURLToPath(import.meta.url))).replaceAll('\\', '/');
const LOCK = 'lock.json';
const MARK = 'lock-works';

const placeOf = ({ commonFolder }, name) => join(commonFolder, 'noslop', name);

export const commandFor = (name) => `node "${SCRIPTS}/flow.mjs" ${name}`;
export const TRY_LOCK = commandFor('try-lock');

export function readLock(repository) {
  const file = placeOf(repository, LOCK);
  return existsSync(file) ? readJson(file) : null;
}

export function removeLock(repository) {
  for (const name of [LOCK, MARK]) rmSync(placeOf(repository, name), { force: true });
}

export function saveLock(repository, more = {}) {
  rmSync(placeOf(repository, MARK), { force: true });
  writeWhole(placeOf(repository, LOCK), `${JSON.stringify({ scripts: SCRIPTS, ...more }, null, 2)}\n`);
}

export const isSeenToWork = (repository) => existsSync(placeOf(repository, MARK));
