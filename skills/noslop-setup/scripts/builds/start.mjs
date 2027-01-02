import { describe, isFinished } from './describe.mjs';
import { giveNewRound } from './new-round.mjs';
import { removeFromQueue, waitingTasks } from './queue.mjs';
import { readBuild, saveBuild } from './records.mjs';
import { claimTurn, portOf, whoseTurn } from './turn.mjs';

const MOST_CHARACTERS_OF_APPROVAL = 2000;
const MOST_STARTS = 5;
const NOTHING_TO_SAY = { problem: undefined, note: undefined, waitsForUser: undefined };
export const RETELL =
  'Before a new task, retell it to the user in your own words: what, why, what is not included and when it is done. Ask all your questions in the same answer, and wait for a yes. A few sentences are enough for a small task. Show a large task as a list of parts that each do one thing and can be reverted alone, and get one yes to the whole list. Ask first when it cannot be divided like that. Suggest other corrections as tasks of their own.';

export function whyNotContinued(known, { name, continue: goesOn = false }) {
  if (typeof goesOn !== 'boolean') return '"continue" must be true or false.';
  if (!goesOn) return null;
  if (!known) return `There is no task ${name}, so it cannot be continued.`;
  return known.state === 'stopped' ? null : `Only a stopped task can be continued.\n${describe(known)}`;
}

export const isApproval = (words) =>
  typeof words === 'string' && words.trim() !== '' && words.length <= MOST_CHARACTERS_OF_APPROVAL;

export function demandStart(known, given) {
  const { task, agent, approval } = given;
  const whyNot = whyNotContinued(known, given);
  if (whyNot) throw new Error(whyNot);
  if (!known && !isApproval(approval)) {
    throw new Error(`Nothing was started, because the user has not approved this task. ${RETELL}`);
  }
  if (known && known.task !== task) {
    throw new Error('This name belongs to another task. Use a new name.');
  }
  if (known && agent && known.agent !== agent) {
    throw new Error(`${known.agent} already works on this task. Leave out "agent" to go on.`);
  }
  if (!given.continue && !known?.waitsForUser && known?.starts >= MOST_STARTS) {
    throw new Error(`${describe(known)}\nIt was started ${MOST_STARTS} times. Ask the user what to do.`);
  }
}

export const isAnswered = (known, { task, continue: goesOn }) =>
  !goesOn && Boolean(known) && isFinished(known) && known.task === task;

const inNewRound = ({ refused, problem, ...known }) => ({
  ...known,
  state: refused?.code ? 'code' : 'tests',
  advice: problem,
  starts: 0,
});

export async function prepareStart(repository, given) {
  const { name, task, approval, agent, until } = given;
  const release = await claimTurn(repository, name);
  if (!release) return 'taken';
  try {
    const known = readBuild(repository, name);
    if (isAnswered(known, given)) return 'answered';
    demandStart(known, given);
    if (given.continue) await giveNewRound(repository, name);
    const fresh = { name, task, approval, agent, state: 'tests', starts: 0 };
    const start = given.continue ? inNewRound(known) : (known ?? fresh);
    const starts = start.waitsForUser ? start.starts : start.starts + 1;
    saveBuild(repository, { ...start, until, starts, ...NOTHING_TO_SAY });
    return 'started';
  } finally {
    await release();
  }
}

function tellWhyNotStarted(repository, { name, task, approval, agent }, { message }) {
  const known = readBuild(repository, name) ?? { name, task, approval, agent, state: 'stopped', starts: 0 };
  saveBuild(repository, { ...known, note: `It was not started from the queue. ${message}` });
}

const withoutUsedRound = (repository, next) => ({
  ...next,
  continue: Boolean(next.continue) && readBuild(repository, next.name)?.state === 'stopped',
});

async function startOne(repository, next) {
  try {
    return await prepareStart(repository, withoutUsedRound(repository, next));
  } catch (error) {
    tellWhyNotStarted(repository, next, error);
    return 'refused';
  }
}

export const isTimeOver = ({ until }) => until !== undefined && Date.now() >= until;

const nextInTime = (repository) => waitingTasks(repository).find((task) => !isTimeOver(task));

export async function startNext(repository, start) {
  for (let next = nextInTime(repository); next; next = nextInTime(repository)) {
    const outcome = await startOne(repository, next);
    if (outcome === 'taken') return;
    removeFromQueue(repository, next.name);
    if (outcome === 'started') {
      await start(next.name);
      return;
    }
  }
}

export async function runningTask(repository) {
  const running = await whoseTurn(repository);
  if (running) return running;
  const release = await claimTurn(repository, 'queue');
  await release?.();
  const other = release ? null : await whoseTurn(repository);
  if (release || other) return other;
  throw new Error(
    `No task can start: the computer keeps port ${portOf(repository)} for itself, or a program uses it and does not answer. Try once more, and then tell the user.`,
  );
}
