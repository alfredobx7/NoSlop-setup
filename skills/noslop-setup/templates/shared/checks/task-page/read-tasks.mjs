import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from '../files.mjs';

const STEPS = {
  tests: 'An agent writes the tests.',
  lock: 'The tests are being locked.',
  code: 'An agent writes the code.',
  judge: 'The checks and the independent review are running.',
  handOver: 'The approved code is on its way to a pull request.',
};

const recordsIn = (folder) =>
  existsSync(folder)
    ? readdirSync(folder)
        .filter((file) => file.endsWith('.json'))
        .map((file) => readJson(join(folder, file)))
        .filter((record) => typeof record?.name === 'string')
    : [];

const isTimeOver = ({ until }) => until !== undefined && Date.now() >= until;
const byEnd = (one, other) => (one.ended ?? 0) - (other.ended ?? 0);

export function readTasks({ commonFolder }) {
  const folder = join(commonFolder, 'noslop', 'builds');
  const builds = recordsIn(folder).sort(byEnd);
  const waiting = recordsIn(join(folder, 'queue')).sort((one, other) => one.place - other.place);
  const isIn = (tasks, { name }) => tasks.some((task) => task.name === name);
  const begun = builds.filter((build) => Object.hasOwn(STEPS, build.state));
  const questions = begun.filter((build) => build.waitsForUser && !isIn(waiting, build));
  const interrupted = begun.filter(({ problem, waitsForUser }) => problem && !waitsForUser);
  const others = waiting.filter((task) => !isIn(interrupted, task));
  return {
    ready: builds.filter(({ state }) => state === 'done'),
    stopped: builds.filter(({ state }) => state === 'stopped'),
    questions,
    interrupted,
    started: begun.filter((build) => !build.problem && !isIn(waiting, build)),
    waiting: others.filter((task) => !isTimeOver(task)),
    late: others.filter(isTimeOver),
  };
}

export const stepOf = ({ state }) => STEPS[state];
