import { detail, group, nothing, OFF, ON, row, UNKNOWN } from '../../rows.mjs';

const MILLISECONDS = 1000;

function timeOf(value) {
  const time = new Date(typeof value === 'number' ? value * MILLISECONDS : value);
  return Number.isNaN(time.getTime()) ? String(value) : time.toLocaleString('sv-SE');
}

function sandboxRow({ box, kind, folder }) {
  const details = [
    ['Name', box.isOfChecks && box.name],
    ['Agent', box.agent],
    ['Image', box.image],
    ['Folder', folder],
    ['Memory', box.memory],
    ['Processors', box.processors],
    ['Made', box.made && timeOf(box.made)],
    ['Last used', box.used && timeOf(box.used)],
  ];
  const shown = row(box.isOfChecks ? 'The checks' : box.name, box.isRunning ? ON : OFF, {
    summary: `${box.isRunning ? 'Running' : (box.state ?? 'Stopped')} · ${kind.kind}`,
    source: [kind.command, ...kind.args].join(' '),
    details: details.filter(([, text]) => text).map(([title, text]) => detail(title, text)),
  });
  return { ...shown, key: box.name };
}

const summaryOf = ({ isNotRunning, problem }) =>
  isNotRunning
    ? 'Installed, but not running. Start it to see its sandboxes'
    : `Installed, but its sandboxes could not be read. ${problem}`;

const problemRow = (answer) => ({
  ...row(answer.kind.title, UNKNOWN, { summary: summaryOf(answer) }),
  isNothing: true,
});

const runningFirst = (one, other) =>
  Number(other.box.isRunning) - Number(one.box.isRunning) || one.box.name.localeCompare(other.box.name);

const emptyRow = (answers) =>
  answers.every(({ isMissing }) => isMissing)
    ? nothing('No sandbox program', 'No sandbox program was found on this computer')
    : nothing('No sandboxes of this project', 'This project has no sandboxes');

export function runningRows(answers, ours) {
  const problems = answers.filter(({ isNotRunning, problem }) => isNotRunning || problem).map(problemRow);
  const rows = [...ours.toSorted(runningFirst).map(sandboxRow), ...problems];
  return [
    group('Sandboxes of this project', 'running and stopped', () => (rows.length > 0 ? rows : [emptyRow(answers)])),
  ];
}
