import { withoutPasswords } from '../environment/hide-secrets.mjs';

const MOST_NAMES = 10;
const MOST_CHARACTERS_OF_A_NAME = 200;
const MOST_CHARACTERS = 4000;
const MOST_CHARACTERS_OF_A_SHOWN_LINE = 9000;
const MOST_LINES = 40;
const TERMINAL_CODE = /\p{Cc}\[[\d;?]*[@-~]/gu;
const UNSAFE_CHARACTERS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu;

export class Stop extends Error {
  result = 'stopped';
  exitCode = 1;

  constructor(reason, output = '') {
    super(reason);
    this.output = output;
  }
}

export class NotJudged extends Stop {
  result = 'not judged';
  exitCode = 2;
}

export function nameFirst(paths) {
  const names = paths.slice(0, MOST_NAMES).map((path) => path.slice(0, MOST_CHARACTERS_OF_A_NAME));
  return `${names.join(', ')}${paths.length > MOST_NAMES ? ` and ${paths.length - MOST_NAMES} more` : ''}`;
}

export const cleanLine = (text, most = MOST_CHARACTERS) =>
  withoutPasswords(text.replace(TERMINAL_CODE, '').replace(UNSAFE_CHARACTERS, ' ')).slice(0, most).trimEnd();

export const lastLines = (text) =>
  text
    .split('\n')
    .map((line) => cleanLine(line, MOST_CHARACTERS_OF_A_SHOWN_LINE))
    .filter(Boolean)
    .slice(-MOST_LINES);

export const asStop = (error) =>
  error instanceof Stop
    ? error
    : new NotJudged(
        `The gatekeeper could not finish: ${error.message}. Correct that on this computer, and run it again.`,
      );

export const warn = (text) => console.error(cleanLine(text));

const textOf = ({ message, output = '' }) => [cleanLine(message), ...lastLines(output)].join('\n  ');

export async function runCommand(work) {
  try {
    console.log(textOf(await work()));
  } catch (error) {
    const stop = asStop(error);
    console.error(textOf(stop));
    process.exitCode = stop.exitCode;
  }
}
