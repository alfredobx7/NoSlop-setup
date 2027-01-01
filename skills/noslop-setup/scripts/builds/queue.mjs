import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, writeWhole } from '../../templates/shared/checks/files.mjs';

const folderOf = ({ commonFolder }) => join(commonFolder, 'noslop', 'builds', 'queue');
const fileOf = (repository, name) => join(folderOf(repository), `${name}.json`);

export function waitingTasks(repository) {
  mkdirSync(folderOf(repository), { recursive: true });
  return readdirSync(folderOf(repository))
    .filter((file) => file.endsWith('.json'))
    .map((file) => readJson(join(folderOf(repository), file)))
    .filter(Boolean)
    .sort((one, other) => one.place - other.place);
}

const save = (repository, given, place) =>
  writeWhole(fileOf(repository, given.name), `${JSON.stringify({ ...given, place }, null, 2)}\n`);

export function addToQueue(repository, given) {
  const waiting = waitingTasks(repository);
  const known = waiting.find(({ name }) => name === given.name);
  save(repository, given, known?.place ?? (waiting.at(-1)?.place ?? 0) + 1);
}

export const putFirstInQueue = (repository, { name, task, agent, until }) =>
  save(repository, { name, task, agent, until }, (waitingTasks(repository)[0]?.place ?? 0) - 1);

export const removeFromQueue = (repository, name) => rmSync(fileOf(repository, name), { force: true });
