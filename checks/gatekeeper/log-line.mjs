import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { placeInMemory } from './memory.mjs';
import { cleanLine, NotJudged } from './stop.mjs';

export function writeLogLine({ repository, task, attempt, commit, started, step, seconds }, outcome) {
  const path = placeInMemory(repository, 'log.jsonl');
  const { result, message, isPublished } = outcome;
  const ended = new Date().toISOString();
  const line = { task, attempt, commit, started, ended, result, step, reason: cleanLine(message), seconds };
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
