import { rmSync } from 'node:fs';
import { readJson, writeWhole } from '../files.mjs';
import { placeInMemory } from './memory.mjs';

const fileOf = (repository, task) => placeInMemory(repository, 'handoff', `${task}.json`);

export const saveHandoff = (repository, task, record) =>
  writeWhole(fileOf(repository, task), `${JSON.stringify(record, null, 2)}\n`);

export const readHandoff = (repository, task) => readJson(fileOf(repository, task));

export const removeHandoff = (repository, task) => rmSync(fileOf(repository, task), { force: true });
