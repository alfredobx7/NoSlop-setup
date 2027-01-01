import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { placeInMemory } from './memory.mjs';
import { cleanLine, NotJudged } from './stop.mjs';

const logOf = (repository) => placeInMemory(repository, 'log.jsonl');

function parseLine(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

export function readLogLines(repository) {
  const path = logOf(repository);
  if (!existsSync(path)) return [];
  try {
    return readFileSync(path, 'utf8').split('\n').slice(0, -1).map(parseLine);
  } catch (error) {
    throw new NotJudged(`Nothing was started, because ${path} could not be read: ${error.message}. Correct that.`);
  }
}

export function writeLogLine({ repository, task, attempt, commit, started, step, seconds }, outcome) {
  const path = logOf(repository);
  const { result, message, isPublished, round } = outcome;
  const ended = new Date().toISOString();
  const line = { task, attempt, commit, started, ended, result, round, step, reason: cleanLine(message), seconds };
  try {
    mkdirSync(dirname(path), { recursive: true });
    appendFileSync(path, `${JSON.stringify(line)}\n`);
    return outcome;
  } catch (error) {
    const notWritten = `the result could not be written to ${path}: ${error.message}. Correct that`;
    const problem = isPublished
      ? `The branch is published, so look at its pull request on GitHub. Only ${notWritten}.`
      : `Nothing counts, because ${notWritten}, and run the command again.`;
    return result === 'approved'
      ? new NotJudged(problem)
      : new NotJudged(`${problem} The result was: ${message}`, outcome.output);
  }
}
