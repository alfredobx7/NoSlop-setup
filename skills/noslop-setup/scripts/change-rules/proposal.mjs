import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { activeBase } from '../../templates/shared/checks/agents/activation.mjs';
import { readJson, writeWhole } from '../../templates/shared/checks/files.mjs';
import { HOOK_NAMES } from '../../templates/shared/checks/hooks/catalog.mjs';
import { filesOfChoice } from '../flow/change-hooks.mjs';
import { readSetup } from '../flow/record.mjs';
import { composeRules, demandNoLock } from './compose.mjs';

const MOST_FILES = 50;
const MOST_CHARACTERS = 200_000;
const KNOWS_MOVES = 'checks/agents/rules-of-copy.mjs';
const COMMAND = fileURLToPath(new URL('../approve-rules.mjs', import.meta.url)).replaceAll('\\', '/');

const fileOf = ({ commonFolder }, name) => join(commonFolder, 'noslop', 'rules', `${name}.json`);

export const readProposal = (repository, name) => readJson(fileOf(repository, name));
export const removeProposal = (repository, name) => rmSync(fileOf(repository, name), { force: true });

export function rulesNow(repository) {
  const now = activeBase(repository);
  if (now === null) {
    throw new Error('The rules of this project are files in the project. Change them on main, in a pull request.');
  }
  if (repository.read(now, KNOWS_MOVES) === null) {
    throw new Error('The checks of this copy are older. Make a new copy with flow.mjs draft --from in the project.');
  }
  return now;
}

const isFile = (file) =>
  typeof file?.path === 'string' && file.path !== '' && (file.text === null || typeof file.text === 'string');

function demandRightForm({ reason, files, hooks }) {
  const isRight =
    typeof reason === 'string' &&
    reason.trim() !== '' &&
    Array.isArray(files) &&
    files.every(isFile) &&
    (hooks === undefined || (Array.isArray(hooks) && hooks.every((name) => HOOK_NAMES.includes(name)))) &&
    (files.length > 0 || hooks !== undefined);
  if (!isRight) {
    throw new Error(
      `Nothing was saved. Give "reason", and "files" with "path" and "text", or "hooks" with any of: ${HOOK_NAMES.join(', ')}.`,
    );
  }
  if (new Set(files.map(({ path }) => path)).size < files.length) throw new Error('A file is there twice.');
  if (files.length > MOST_FILES || JSON.stringify([reason, files]).length > MOST_CHARACTERS) {
    throw new Error('Nothing was saved: the change is too large to read. Divide it into smaller ones.');
  }
}

function withHooks(repository, now, { files, hooks }) {
  if (hooks === undefined) return files;
  const given = new Map(files.map(({ path, text }) => [path, text]));
  const { consent } = readSetup(repository).records;
  const read = (file) => (given.has(file) ? given.get(file) : repository.read(now, file));
  for (const { file, text } of filesOfChoice(repository, read, { ...consent, hooks })) given.set(file, text);
  return [...given].map(([path, text]) => ({ path, text }));
}

export function composeProposal(repository, now, { reason, files, hooks }) {
  demandRightForm({ reason, files, hooks });
  demandNoLock(files);
  return composeRules(repository, now, withHooks(repository, now, { files, hooks }));
}

export async function propose(repository, { name, reason, files = [], hooks }) {
  const { changes } = await composeProposal(repository, rulesNow(repository), { reason, files, hooks });
  writeWhole(fileOf(repository, name), `${JSON.stringify({ reason, files, hooks }, null, 2)}\n`);
  return [
    `Nothing is changed yet. The proposal "${name}" changes: ${changes.join(', ')}.`,
    'Only the user can approve it, in an own terminal. Show the user these two commands:',
    `cd "${repository.folder}"`,
    `node "${COMMAND}" ${name}`,
  ].join('\n');
}
