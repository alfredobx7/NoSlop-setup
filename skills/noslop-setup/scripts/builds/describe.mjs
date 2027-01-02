import { LINES_OF_TWO_REPORTS, lastLines } from '../../templates/shared/checks/gatekeeper/stop.mjs';

const PLACES = {
  collect: 'The files are being handed in.',
  tests: 'An agent writes the tests.',
  lock: 'The tests are being locked.',
  code: 'An agent writes the code.',
  judge: 'The checks and the independent review are running.',
  handOver: 'The approved code is on its way to a pull request.',
  done: 'Finished. Only the user merges.',
  stopped:
    'Stopped. The user decides what happens next. To go on with a new round of tries, call build with the same name and continue: true.',
};

const wholeReport = (text) => lastLines(text, LINES_OF_TWO_REPORTS).map((line) => `  ${line}`);

const STOPPED_HAND_IN = 'Stopped. Correct the files in the project folder, and call hand_in again with the same name.';

const STOPPED_PACKAGES =
  'Stopped. When the problem below is solved, call packages again with the same name and the same values, or with corrected ones.';

function placeOf({ state, isHandIn, packages }) {
  if (!isHandIn || state !== 'stopped') return PLACES[state] ?? state;
  return packages ? STOPPED_PACKAGES : STOPPED_HAND_IN;
}

export const describe = ({ name, state, isHandIn, packages, problem, result, note }) =>
  [
    `${name}: ${placeOf({ state, isHandIn, packages })}`,
    ...[problem, result, note].filter(Boolean).flatMap(wholeReport),
  ].join('\n');

export const isFinished = ({ state }) => ['done', 'stopped'].includes(state);
