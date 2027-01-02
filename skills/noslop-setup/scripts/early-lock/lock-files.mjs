import { existsSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson, writeWhole } from '../../templates/shared/checks/files.mjs';

export const SCRIPTS = dirname(dirname(fileURLToPath(import.meta.url))).replaceAll('\\', '/');
const LOCK = 'lock.json';
const MARK = 'lock-works';
const OPENED = 'opened.json';
const AGENTS_WROTE = 'agents-wrote.json';

const placeOf = ({ commonFolder }, name) => join(commonFolder, 'noslop', name);

export const commandFor = (name) => `node "${SCRIPTS}/flow.mjs" ${name}`;
export const TRY_LOCK = commandFor('try-lock');

export const haveAgentsWritten = (repository) => existsSync(placeOf(repository, AGENTS_WROTE));

export const rememberThatAgentsWrite = (repository, until) =>
  writeWhole(placeOf(repository, AGENTS_WROTE), `${JSON.stringify({ until })}\n`);

export const openedFile = (repository) => placeOf(repository, OPENED);

export function readLock(repository) {
  const file = placeOf(repository, LOCK);
  return existsSync(file) ? readJson(file) : null;
}

export function removeLock(repository) {
  for (const name of [LOCK, MARK, OPENED]) rmSync(placeOf(repository, name), { force: true });
}

export function saveLock(repository, more = {}) {
  for (const name of [MARK, OPENED]) rmSync(placeOf(repository, name), { force: true });
  writeWhole(placeOf(repository, LOCK), `${JSON.stringify({ scripts: SCRIPTS, ...more }, null, 2)}\n`);
}

export const isSeenToWork = (repository) => existsSync(placeOf(repository, MARK));
