import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Stop } from './stop.mjs';

const FILE = 'checks/own-hooks.json';
const MOMENTS = ['commit-msg', 'branch', 'files'];

function readHook(hook, index) {
  const { when, stopWhen, message } = hook ?? {};
  if (
    !MOMENTS.includes(when) ||
    typeof stopWhen !== 'string' ||
    stopWhen === '' ||
    typeof message !== 'string' ||
    message.trim() === ''
  ) {
    throw new Stop(`Entry ${index + 1} in ${FILE} needs "when" (${MOMENTS.join(', ')}), "stopWhen" and "message".`);
  }
  try {
    return { when, message, pattern: new RegExp(stopWhen, 'iu') };
  } catch (error) {
    throw new Stop(`"stopWhen" in entry ${index + 1} in ${FILE} is not a regular expression: ${error.message}`);
  }
}

export function readOwnHooks(repository) {
  const path = join(repository.folder, FILE);
  const inFolder = !repository.tree && existsSync(path) ? readFileSync(path, 'utf8') : null;
  const text = repository.tree ? repository.read(repository.tree, FILE) : inFolder;
  if (text === null) {
    return [];
  }
  try {
    return JSON.parse(text).map(readHook);
  } catch (error) {
    throw error instanceof Stop ? error : new Stop(`${FILE} could not be read: ${error.message}`);
  }
}

export function checkOwnHooks(repository, when, texts) {
  for (const { message, pattern } of readOwnHooks(repository).filter((hook) => hook.when === when)) {
    const found = texts.find((text) => pattern.test(text));
    if (found !== undefined) {
      throw new Stop(`${message}\nStopped by the project's own rule in ${FILE}: ${found.trim().split('\n')[0]}`);
    }
  }
}
