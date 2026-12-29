import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, writeWhole } from '../../templates/shared/checks/files.mjs';
import { PATHS } from './steps.mjs';

const fileOf = (repository) => join(repository.commonFolder, 'noslop', 'setup.json');

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isWhole = (setup) =>
  isObject(setup) &&
  Object.hasOwn(PATHS, setup.path) &&
  isObject(setup.records) &&
  typeof setup.mainBranch === 'string';

export function readSetup(repository) {
  const file = fileOf(repository);
  if (!existsSync(file)) {
    return null;
  }
  const setup = readJson(file);
  if (!isWhole(setup)) {
    throw new Error(
      `setup.json is damaged: ${file}. Tell the user, and start over with: node flow.mjs where --use <place> --again`,
    );
  }
  return setup;
}

export const isFromOlderVersion = ({ records: { consent } }) =>
  consent?.state === 'done' && !(Array.isArray(consent.hooks) && Array.isArray(consent.agents));

export const saveSetup = (repository, setup) => writeWhole(fileOf(repository), `${JSON.stringify(setup, null, 2)}\n`);
