import { parseArgs } from 'node:util';
import { isDangerousPath } from './path-names.mjs';
import { NotJudged } from './stop.mjs';

const TASK_NAME = /^[a-z0-9][a-z0-9-]*$/;
const ADDRESS = /^([a-z0-9][\w.-]*)\/(\w[\w./@+#-]*)$/i;

export function readAddress(text) {
  const [, sandbox, branch] = ADDRESS.exec(text) ?? [];
  return branch ? { sandbox, branch } : null;
}

export function readCommand(options, usage) {
  const refuse = (problem) => new NotJudged(`Nothing was started: ${problem} Write the command like this:`, usage);
  let given;
  try {
    given = parseArgs({ options, allowPositionals: true });
  } catch (error) {
    throw refuse(`${error.message}.`);
  }
  const [task, ...others] = given.positionals;
  if (!TASK_NAME.test(task ?? '') || others.length > 0) {
    throw refuse('it needs one task, named with small letters, digits and -.');
  }
  if (isDangerousPath(task)) {
    throw refuse('Windows reserves the name of this task. Use another name.');
  }
  return { task, values: given.values, refuse };
}
