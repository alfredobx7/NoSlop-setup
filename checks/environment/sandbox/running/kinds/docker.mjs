import { containerOf } from '../container.mjs';
import { entriesOf, textOf } from '../shape.mjs';

const BETWEEN_LABELS = /,(?=[\w.-]+=)/;

function labelsIn(text) {
  const pairs = textOf(text).split(BETWEEN_LABELS);
  return Object.fromEntries(pairs.map((pair) => [pair.split('=')[0], pair.slice(pair.indexOf('=') + 1)]));
}

export const docker = {
  title: 'Docker',
  kind: 'Docker container',
  command: 'docker',
  args: ['ps', '--all', '--format', 'json'],
  unreachable: /failed to connect|cannot connect to the docker daemon|error during connect/i,
  read: (answer) =>
    entriesOf(
      answer
        .split('\n')
        .filter((line) => line.trim())
        .map((line) => JSON.parse(line)),
    ).map((entry) => containerOf({ name: entry.Names, labels: labelsIn(entry.Labels), entry, made: entry.CreatedAt })),
};
