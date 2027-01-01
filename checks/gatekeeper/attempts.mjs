import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from '../files.mjs';
import { fetchBase } from './fetch.mjs';
import { readLogLines, writeLogLine } from './log-line.mjs';
import { placeInMemory } from './memory.mjs';
import { makeNewFile } from './new-file.mjs';
import { demandReviewerToPublish } from './publish-branch.mjs';
import { NotJudged, Stop } from './stop.mjs';

const MOST_RUNS_WITHOUT_JUDGEMENT = 10;

const ATTEMPTS = 'attempts';
const NOT_JUDGED = 'not-judged';
const NEW_ROUND = 'new round';
const FIRST_ROUND = 1;

const folderOf = ({ repository, task, round }, kind) =>
  placeInMemory(repository, kind, task, ...(round > FIRST_ROUND ? [`round-${round}`] : []));
const fileOf = (facts, kind, number) => join(folderOf(facts, kind), `${number}.json`);

const currentRound = ({ repository, task }) =>
  readLogLines(repository)
    .filter((line) => line?.task === task && line.result === NEW_ROUND)
    .reduce((newest, { round }) => Math.max(newest, round), FIRST_ROUND);

function isUsedUp(facts, { attempts }) {
  if (existsSync(fileOf(facts, NOT_JUDGED, MOST_RUNS_WITHOUT_JUDGEMENT))) return true;
  const folder = folderOf(facts, ATTEMPTS);
  const used = existsSync(folder) ? readdirSync(folder).map((file) => readJson(join(folder, file))) : [];
  const limits = used.map((attempt) => attempt?.most).filter(Number.isInteger);
  return used.length >= Math.min(attempts, ...limits);
}

export function startRound(given) {
  const facts = { ...given, round: currentRound(given) };
  if (!isUsedUp(facts, fetchBase(facts))) {
    return {
      result: 'same round',
      message: `The task "${facts.task}" still has attempts left in round ${facts.round}, so it goes on there and gets no more.`,
    };
  }
  const round = facts.round + 1;
  const message = `A new round was started for the task "${facts.task}": round ${round}.`;
  const outcome = writeLogLine(facts, { result: NEW_ROUND, message, round });
  if (outcome instanceof Stop) throw outcome;
  if (currentRound(facts) < round) {
    throw new NotJudged(`The log has no whole line about round ${round} of the task "${facts.task}". Run it again.`);
  }
  return outcome;
}

function takeFirstFree(facts, kind, most) {
  const content = `${JSON.stringify({ started: facts.started, most })}\n`;
  for (let number = 1; number <= most; number += 1) {
    if (makeNewFile(fileOf(facts, kind, number), content)) {
      return number;
    }
  }
  return null;
}

export function startAttempt(given) {
  const facts = { ...given, round: currentRound(given) };
  const base = fetchBase(facts);
  if (facts.isToBePublished) {
    demandReviewerToPublish(base);
  }
  const refuse = (reason) =>
    new Stop(
      `The task "${facts.task}" is stopped: ${reason}, so nothing was judged. Show the user the reasons in ${placeInMemory(facts.repository, 'log.jsonl')}. The user decides what happens next: a clearer or smaller task with a new name, or a new round of attempts. For a new round, call build with the same name and continue: true.`,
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
  return { ...base, attempt, round: facts.round };
}

export function giveAttemptBack(facts) {
  if (facts.isBeingJudged) {
    takeFirstFree(facts, NOT_JUDGED, MOST_RUNS_WITHOUT_JUDGEMENT);
  }
  rmSync(fileOf(facts, ATTEMPTS, facts.attempt), { force: true });
}
