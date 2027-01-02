import { existsSync, readFileSync } from 'node:fs';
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

export function readOrForget(repository) {
  try {
    return readSetup(repository);
  } catch {
    return null;
  }
}

export const isFromOlderVersion = ({ records: { consent } }) =>
  consent?.state === 'done' && !(Array.isArray(consent.hooks) && Array.isArray(consent.agents));

function readEarlier(file) {
  try {
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  } catch {
    return { locked: true };
  }
}

const isLocked = (setup) =>
  setup?.locked === true ||
  (setup?.records?.['agent-hooks']?.state === 'done' &&
    ['gatekeeper', 'sandbox'].includes(setup.records.consent?.agentMode));

export function saveSetup(repository, { locked, ...setup }) {
  const file = fileOf(repository);
  const isOpen = setup.records.consent?.agentMode === 'local';
  const staysLocked = !isOpen && [readEarlier(file), { ...setup, locked }].some(isLocked);
  writeWhole(file, `${JSON.stringify(staysLocked ? { ...setup, locked: true } : setup, null, 2)}\n`);
}
