import { describe } from './describe.mjs';
import { waitingTasks } from './queue.mjs';
import { allBuilds } from './records.mjs';
import { isTimeOver } from './start.mjs';

const STARTS_BY_ITSELF = 'They run one at a time, and start by themselves, also when this chat is closed.';
const STANDS_STILL =
  'Nothing is running. To go on, call build with only the name of the task that was interrupted, or of the first one that waits.';
export const TIME_IS_OVER =
  'The time that the user gave is over, so these tasks do not start. Ask the user for more hours, and call queue again with the names of these tasks.';

const PARTS = [
  { title: 'Ready. Merge those that are still open, in this order:', has: ({ state }) => state === 'done' },
  { title: 'Stopped. The user decides:', has: ({ state }) => state === 'stopped' },
  { title: 'Working on it now:', has: ({ name }, running) => name === running },
  { title: 'Interrupted. Look at the reason:', has: () => true },
];

const namesOf = (tasks) => tasks.map(({ name }) => name).join(', ');

export function describeWaiting(repository, running) {
  const waiting = waitingTasks(repository);
  const late = waiting.filter(isTimeOver);
  const inTime = waiting.filter((task) => !isTimeOver(task));
  return [
    inTime.length > 0 && `Waiting, in this order: ${namesOf(inTime)}. ${running ? STARTS_BY_ITSELF : STANDS_STILL}`,
    late.length > 0 && `Not started: ${namesOf(late)}. ${TIME_IS_OVER}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function reportOf(repository, running) {
  const builds = allBuilds(repository).sort((one, other) => (one.ended ?? 0) - (other.ended ?? 0));
  const partOf = (build) => PARTS.find(({ has }) => has(build, running));
  const parts = PARTS.map((part) => ({ ...part, builds: builds.filter((build) => partOf(build) === part) }))
    .filter((part) => part.builds.length > 0)
    .map((part) => [part.title, ...part.builds.map(describe)].join('\n\n'));
  return [...parts, describeWaiting(repository, running)].filter(Boolean).join('\n\n') || 'There is no task yet.';
}
