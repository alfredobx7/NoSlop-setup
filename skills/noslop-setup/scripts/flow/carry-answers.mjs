import { existsSync, realpathSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { Repository } from '../../templates/shared/checks/git.mjs';
import { readSetup, saveSetup } from './record.mjs';
import { stepsFor } from './steps.mjs';

const ANSWERS = ['retell', 'confirm', 'stack', 'choices', 'consent'];

function withoutPlace(name, record) {
  if (name !== 'consent') return record;
  const { choices: _choices, ownSandbox: _ownSandbox, ...consent } = record;
  return consent;
}

const isStillOffered = (name, { agents = [], agentMode }) =>
  name !== 'consent' || agents.length === 0 || agentMode === 'gatekeeper';

export function withAnswersOf(from, to) {
  const wanted = stepsFor({ ...to, records: {} }).filter(
    (name) => ANSWERS.includes(name) && from.records[name] && isStillOffered(name, from.records[name]),
  );
  return { ...to, records: Object.fromEntries(wanted.map((name) => [name, withoutPlace(name, from.records[name])])) };
}

const CHOSEN = ['hooks', 'agents', 'sandbox', 'agentMode'];
const chosenIn = ({ records: { choices, consent } }) => [
  choices?.state === 'declined',
  ...CHOSEN.map((name) => consent?.[name]),
];

function hasOnlyCarriedAnswers({ carried, records }) {
  return Object.keys(records).length === 0 || isDeepStrictEqual(records, carried);
}

function saveInCopy(setup) {
  const copy = new Repository(setup.copy);
  const waiting = readSetup(copy);
  if (!waiting) throw new Error('its file setup.json is missing. Make a new copy with where --use both --again.');
  if (hasOnlyCarriedAnswers(waiting)) {
    const answered = withAnswersOf(setup, waiting);
    saveSetup(copy, { ...answered, carried: answered.records });
    return null;
  }
  return isDeepStrictEqual(chosenIn(waiting), chosenIn(setup))
    ? null
    : `The copy keeps its own choices, because it has gone further: ${setup.copy}. Tell the user. For the new choices there too, make a new copy with where --use both --again. The questions are then asked again.`;
}

export function carryToCopy(setup) {
  if (!setup.copy || !existsSync(setup.copy)) return null;
  try {
    return saveInCopy(setup);
  } catch (error) {
    return `The answers could not be saved in the copy ${setup.copy}: ${error.message}`;
  }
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
