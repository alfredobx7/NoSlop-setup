import { existsSync, realpathSync } from 'node:fs';
import { Repository } from '../../templates/shared/checks/git.mjs';
import { readSetup, saveSetup } from './record.mjs';
import { stepsFor } from './steps.mjs';

const ANSWERS = ['retell', 'confirm', 'stack', 'choices', 'consent'];

function withoutPlace(name, record) {
  if (name !== 'consent') return record;
  const { choices: _choices, ownSandbox: _ownSandbox, ...consent } = record;
  return consent;
}

export function withAnswersOf(from, to) {
  const wanted = stepsFor({ ...to, records: {} }).filter((name) => ANSWERS.includes(name) && from.records[name]);
  return { ...to, records: Object.fromEntries(wanted.map((name) => [name, withoutPlace(name, from.records[name])])) };
}

export function carryToCopy(setup) {
  if (!setup.copy || !existsSync(setup.copy)) return;
  const copy = new Repository(setup.copy);
  const waiting = readSetup(copy);
  if (waiting?.draft && Object.keys(waiting.records).length === 0) saveSetup(copy, withAnswersOf(setup, waiting));
}

export function answersOfCopy(source, folder, verify) {
  try {
    const repository = new Repository(folder);
    const setup = readSetup(repository);
    verify(repository, setup);
    if (setup.draft.source !== realpathSync.native(source.folder)) throw new Error('Another project.');
    return setup;
  } catch (error) {
    throw new Error(`${folder} is not a private copy of this project, so no answers were taken from it.`, {
      cause: error,
    });
  }
}
