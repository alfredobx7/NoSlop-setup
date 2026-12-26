import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fetchBase } from './fetch.mjs';
import { placeInMemory } from './memory.mjs';
import { Stop } from './stop.mjs';

const claimOf = ({ repository, task }, attempt) => placeInMemory(repository, 'attempts', task, `${attempt}.json`);

function claim(facts, attempt) {
  const path = claimOf(facts, attempt);
  mkdirSync(dirname(path), { recursive: true });
  try {
    writeFileSync(path, `${JSON.stringify({ started: new Date().toISOString() })}\n`, { flag: 'wx' });
    return true;
  } catch (error) {
    if (error.code === 'EEXIST') {
      return false;
    }
    throw error;
  }
}

export function startAttempt(facts) {
  const base = fetchBase(facts);
  for (let attempt = 1; attempt <= base.attempts; attempt += 1) {
    if (claim(facts, attempt)) {
      return { ...base, attempt };
    }
  }
  throw new Stop(
    `The task "${facts.task}" is stopped: no attempt is left of ${base.attempts}, so nothing was judged. Show the user the reasons in ${placeInMemory(facts.repository, 'log.jsonl')}. The user decides what happens next, such as a clearer or smaller task with a new name.`,
  );
}

export const giveAttemptBack = (facts) => rmSync(claimOf(facts, facts.attempt), { force: true });
