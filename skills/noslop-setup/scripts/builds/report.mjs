import { describe } from './describe.mjs';
import { waitingTasks } from './queue.mjs';
import { allBuilds } from './records.mjs';
import { isTimeOver } from './start.mjs';

const STARTS_BY_ITSELF = 'They run one at a time, and start by themselves, also when this chat is closed.';
const STANDS_STILL =
  'Nothing is running. To go on, call build with only the name of the task that was interrupted, or of the first one that waits.';
export const TIME_IS_OVER =
  'The time that the user gave is over, so these tasks do not start. Ask the user for more hours, and call queue again with the names of these tasks.';

const checkedAs = (part) => (build, _running, checked) => checked?.get(build.name)?.part === part;

const PARTS = [
  { title: 'Merged already:', has: checkedAs('merged') },
  { title: 'The branch is gone from GitHub, so it was merged or closed:', has: checkedAs('closed') },
  {
    title:
      'Ready. Works with the newest main. Merge those that are still open in this order, and check again after each one:',
    has: checkedAs('ready'),
  },
  { title: 'Not ready. Do not merge these now:', has: checkedAs('notReady') },
  { title: 'Could not be checked again. Look at the reason:', has: checkedAs('unknown') },
  { title: 'Ready. Merge those that are still open, in this order:', has: ({ state }) => state === 'done' },
  { title: 'Stopped. The user decides:', has: ({ state }) => state === 'stopped' },
  { title: 'Working on it now:', has: ({ name }, running) => name === running },
  {
    title: 'Waits for the user to approve files. The other tasks go on. After the approval, call build with the name:',
    has: ({ waitsForUser }) => waitsForUser,
  },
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

function describeChecked(build, checked) {
  const found = checked?.get(build.name);
  return found ? describe({ ...build, problem: found.output }) : describe(build);
}

export function reportOf(repository, running, checked) {
  const builds = allBuilds(repository).sort((one, other) => (one.ended ?? 0) - (other.ended ?? 0));
  const partOf = (build) => PARTS.find(({ has }) => has(build, running, checked));
  const parts = PARTS.map((part) => ({ ...part, builds: builds.filter((build) => partOf(build) === part) }))
    .filter((part) => part.builds.length > 0)
    .map((part) => [part.title, ...part.builds.map((build) => describeChecked(build, checked))].join('\n\n'));
  return [...parts, describeWaiting(repository, running)].filter(Boolean).join('\n\n') || 'There is no task yet.';
}
