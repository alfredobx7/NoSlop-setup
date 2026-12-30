import { HIGHEST_LIMIT, isModelName, isSandboxName } from '../agents/options.mjs';

const MINUTES = 15;
const MOST_MINUTES = 60;

function demand(isRight, rule) {
  if (!isRight) {
    throw new Error(`in the "reviewer" of "gatekeeper", ${rule}`);
  }
}

function readOne(given) {
  const { sandbox, limit, minutes = MINUTES, model } = { ...given };
  const isLimit = limit === undefined || (typeof limit === 'number' && limit > 0 && limit <= HIGHEST_LIMIT);
  const isMinutes = Number.isInteger(minutes) && minutes >= 1 && minutes <= MOST_MINUTES;
  demand(isSandboxName(sandbox), '"sandbox" must be the name of a sandbox, as `sbx ls` shows it');
  demand(isLimit, `"limit" must be a number above 0 and at most ${HIGHEST_LIMIT}`);
  demand(isMinutes, `"minutes" must be a whole number from 1 to ${MOST_MINUTES}`);
  demand(model === undefined || isModelName(model), '"model" must be the name of a model');
  return { sandbox, limit, seconds: minutes * 60, model };
}

function readReserve({ reserve }, reviewer) {
  try {
    demand(reserve?.reserve === undefined, 'there can be only one reserve');
    const read = readOne(reserve);
    demand(!isSameSandbox(read, reviewer), '"sandbox" must be another sandbox than the one of the reviewer');
    return read;
  } catch (error) {
    throw new Error(`in the "reserve", ${error.message}`);
  }
}

export const isSameSandbox = (one, other) => one.sandbox.toLowerCase() === other.sandbox.toLowerCase();

export const allReviewers = ({ reserve = null, ...reviewer }) => (reserve ? [reviewer, reserve] : [reviewer]);

export function reviewerIn({ gatekeeper }) {
  const given = gatekeeper?.reviewer;
  if (given === undefined) {
    return null;
  }
  const reviewer = readOne(given);
  return given.reserve === undefined ? reviewer : { ...reviewer, reserve: readReserve(given, reviewer) };
}
