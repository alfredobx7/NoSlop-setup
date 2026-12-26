import { existsSync, rmSync } from 'node:fs';
import { fetchBase } from './fetch.mjs';
import { placeInMemory } from './memory.mjs';
import { makeNewFile } from './new-file.mjs';
import { demandReviewerToPublish } from './publish-branch.mjs';
import { Stop } from './stop.mjs';

const MOST_RUNS_WITHOUT_JUDGEMENT = 10;

const ATTEMPTS = 'attempts';
const NOT_JUDGED = 'not-judged';

const fileOf = ({ repository, task }, kind, number) => placeInMemory(repository, kind, task, `${number}.json`);

function takeFirstFree(facts, kind, most) {
  const content = `${JSON.stringify({ started: facts.started })}\n`;
  for (let number = 1; number <= most; number += 1) {
    if (makeNewFile(fileOf(facts, kind, number), content)) {
      return number;
    }
  }
  return null;
}

export function startAttempt(facts) {
  const base = fetchBase(facts);
  if (facts.isToBePublished) {
    demandReviewerToPublish(base);
  }
  const refuse = (reason) =>
    new Stop(
      `The task "${facts.task}" is stopped: ${reason}, so nothing was judged. Show the user the reasons in ${placeInMemory(facts.repository, 'log.jsonl')}. The user decides what happens next, such as a clearer or smaller task with a new name.`,
    );
  if (existsSync(fileOf(facts, NOT_JUDGED, MOST_RUNS_WITHOUT_JUDGEMENT))) {
    throw refuse(
      `${MOST_RUNS_WITHOUT_JUDGEMENT} runs started the checks or the reviewer and ended without a judgement`,
    );
  }
  const attempt = takeFirstFree(facts, ATTEMPTS, base.attempts);
  if (!attempt) {
    throw refuse(`no attempt is left of ${base.attempts}`);
  }
  return { ...base, attempt };
}

export function giveAttemptBack(facts) {
  if (facts.isBeingJudged) {
    takeFirstFree(facts, NOT_JUDGED, MOST_RUNS_WITHOUT_JUDGEMENT);
  }
  rmSync(fileOf(facts, ATTEMPTS, facts.attempt), { force: true });
}
