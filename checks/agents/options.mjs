import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { Stop } from './stop.mjs';

const SANDBOX_NAME = /^[A-Za-z0-9][A-Za-z0-9.-]*$/;
const MODEL_NAME = /^[A-Za-z0-9][\w.:/@[\]-]*$/;
const NUMBER = /^\d+(\.\d+)?$/;
const WHOLE_NUMBER = /^\d+$/;
export const HIGHEST_LIMIT = 10;
const MOST_MINUTES = 240;

export const isSandboxName = (name) => typeof name === 'string' && SANDBOX_NAME.test(name);
export const isModelName = (name) => typeof name === 'string' && MODEL_NAME.test(name);

function parse(args) {
  try {
    return parseArgs({
      args,
      options: {
        sandbox: { type: 'string' },
        task: { type: 'string' },
        limit: { type: 'string' },
        minutes: { type: 'string' },
        model: { type: 'string' },
        prove: { type: 'boolean' },
      },
    }).values;
  } catch (error) {
    throw new Stop(`${error.message}\nThe options are --sandbox, --task, --limit, --minutes, --model and --prove.`);
  }
}

function readTask(file) {
  if (!file) {
    throw new Stop('Give a text file with the task: --task <file>.');
  }
  try {
    return readFileSync(file, 'utf8');
  } catch (error) {
    throw new Stop(`The task file ${file} cannot be read (${error.code}). Give another file with --task.`);
  }
}

function checkNumbers({ limit, minutes }) {
  if (limit !== undefined && !(NUMBER.test(limit) && Number(limit) > 0 && Number(limit) <= HIGHEST_LIMIT)) {
    throw new Stop(`--limit must be a number above 0 and at most ${HIGHEST_LIMIT}, such as --limit 2.`);
  }
  if (!(WHOLE_NUMBER.test(minutes) && Number(minutes) >= 1 && Number(minutes) <= MOST_MINUTES)) {
    throw new Stop(`--minutes must be a whole number from 1 to ${MOST_MINUTES}, such as --minutes 30.`);
  }
}

function readWork({ task: file, limit, minutes = '30', model }) {
  checkNumbers({ limit, minutes });
  if (model !== undefined && !MODEL_NAME.test(model)) {
    throw new Stop('--model must be the name of a model.');
  }
  const task = readTask(file);
  if (!task.trim()) {
    throw new Stop(`The task file ${file} is empty. Write the task in it first.`);
  }
  return { task, limit, seconds: Number(minutes) * 60, model };
}

export function readOptions(args) {
  const { sandbox = '', prove = false, ...forTheAgent } = parse(args);
  if (!SANDBOX_NAME.test(sandbox)) {
    throw new Stop('Give the name of the sandbox, as `sbx ls` shows it: --sandbox <name>.');
  }
  if (prove && Object.keys(forTheAgent).length > 0) {
    throw new Stop('--prove starts no agent. Use it with only --sandbox.');
  }
  return { sandbox, work: prove ? null : readWork(forTheAgent) };
}
