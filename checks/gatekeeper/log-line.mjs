import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { placeInMemory } from './memory.mjs';
import { cleanLine, NotJudged } from './stop.mjs';

export function writeLogLine({ repository, task, attempt, commit, started, step, seconds }, stop) {
  const path = placeInMemory(repository, 'log.jsonl');
  const result = stop instanceof NotJudged ? 'not judged' : 'stopped';
  const ended = new Date().toISOString();
  const line = { task, attempt, commit, started, ended, result, step, reason: cleanLine(stop.message), seconds };
  try {
    mkdirSync(dirname(path), { recursive: true });
    appendFileSync(path, `${JSON.stringify(line)}\n`);
    return stop;
  } catch (error) {
    const problem = `Nothing counts, because the result could not be written to ${path}: ${error.message}. Correct that, and run the command again.`;
    return new NotJudged(`${problem} The result was: ${stop.message}`, stop.output);
  }
}
