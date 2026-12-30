import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HOOK_NAMES } from './hooks/catalog.mjs';
import { reviewerIn } from './gatekeeper/reviewer-settings.mjs';
import { isSandbox, readSettings, SettingsError } from './settings.mjs';

export const PERSONAL_FILE = 'noslop/settings.json';
export const PERSONAL_PLACE = `${PERSONAL_FILE} in the git folder of this computer`;
const KEYS = ['sandbox', 'hooks', 'gatekeeper'];
const KEYS_OF_GATEKEEPER = ['reviewer'];

export class PersonalSettingsError extends SettingsError {}

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

function personalText(repository) {
  const path = join(repository.commonFolder, PERSONAL_FILE);
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

function demandRightReviewer(choices) {
  try {
    reviewerIn(choices);
  } catch (error) {
    throw new PersonalSettingsError(`${PERSONAL_PLACE} is not right: ${error.message}.`);
  }
}

const isListOfHooks = (hooks) => Array.isArray(hooks) && hooks.every((name) => HOOK_NAMES.includes(name));

export function demandRightChoices(choices) {
  const isRight =
    isObject(choices) &&
    (choices.hooks === undefined || isListOfHooks(choices.hooks)) &&
    Object.keys(choices).every((key) => KEYS.includes(key)) &&
    [choices.sandbox, choices.gatekeeper].every((value) => value === undefined || isObject(value)) &&
    Object.keys(choices.gatekeeper ?? {}).every((key) => KEYS_OF_GATEKEEPER.includes(key)) &&
    (choices.sandbox === undefined || isSandbox(choices.sandbox));
  if (!isRight) {
    throw new PersonalSettingsError(
      `${PERSONAL_PLACE} may only have ${KEYS.join(', ')}. "hooks" is a list with any of: ${HOOK_NAMES.join(', ')}. "sandbox" needs "program" and "image", and "gatekeeper" may only have ${KEYS_OF_GATEKEEPER.join(', ')}. The rest belongs to the project.`,
    );
  }
  demandRightReviewer(choices);
}

export function personalChoices(repository) {
  const text = personalText(repository);
  if (text === null) return {};
  let choices;
  try {
    choices = JSON.parse(text);
  } catch (error) {
    throw new PersonalSettingsError(`${PERSONAL_PLACE} could not be read: ${error.message}`);
  }
  demandRightChoices(choices);
  return choices;
}

function joinSandbox(shared, personal) {
  if (!shared || !personal) return shared ?? personal;
  return { ...shared, program: personal.program };
}

export const joinPersonal = (project, { sandbox, hooks = [], gatekeeper }) => ({
  ...project,
  sandbox: joinSandbox(project.sandbox, sandbox) ?? null,
  hooks: project.hooks && [...new Set([...project.hooks, ...hooks])],
  gatekeeper: { ...project.gatekeeper, ...gatekeeper },
});

export function settingsWithPersonal(repository, text) {
  const project = readSettings(text);
  const joined = joinPersonal({ ...JSON.parse(text), hooks: project.hooks }, personalChoices(repository));
  try {
    return readSettings(JSON.stringify(joined));
  } catch (error) {
    throw new PersonalSettingsError(`${PERSONAL_PLACE} does not fit the project: ${error.message}`);
  }
}

export function personalFingerprint(repository) {
  const text = personalText(repository);
  return text === null ? null : createHash('sha256').update(text).digest('hex');
}
