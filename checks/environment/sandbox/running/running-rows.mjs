import { detail, group, nothing, OFF, ON, row, UNKNOWN } from '../../rows.mjs';

const MILLISECONDS = 1000;

function timeOf(value) {
  const time = new Date(typeof value === 'number' ? value * MILLISECONDS : value);
  return Number.isNaN(time.getTime()) ? String(value) : time.toLocaleString('sv-SE');
}

function sandboxRow({ box, kind }) {
  const details = [
    ['Name', box.isOfChecks && box.name],
    ['Agent', box.agent],
    ['Image', box.image],
    ['Folder', box.folder],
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
    : nothing('No sandboxes', 'No sandboxes');

export function runningRows(answers, found) {
  const sorted = [...found].sort(runningFirst);
  const ours = sorted.filter(({ isOurs }) => isOurs).map(sandboxRow);
  const others = sorted.filter(({ isOurs }) => !isOurs).map(sandboxRow);
  const known = [...ours, ...answers.filter(({ isNotRunning, problem }) => isNotRunning || problem).map(problemRow)];
  const isOnlyOthers = known.length === 0 && others.length > 0;
  const about = isOnlyOthers ? 'no sandboxes of this project' : 'the sandboxes of this project';
  const groups = [
    group('Sandboxes on this computer', about, () => (known.length > 0 || isOnlyOthers ? known : [emptyRow(answers)])),
  ];
  return others.length > 0
    ? [...groups, group('Sandboxes of other projects', 'also on this computer', () => others)]
    : groups;
}
