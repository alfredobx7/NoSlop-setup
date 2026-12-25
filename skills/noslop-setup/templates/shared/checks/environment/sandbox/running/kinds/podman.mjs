import { containerOf } from '../container.mjs';
import { entriesOf } from '../shape.mjs';

export const podman = {
  title: 'Podman',
  kind: 'Podman container',
  command: 'podman',
  args: ['ps', '--all', '--format', 'json'],
  unreachable: /cannot connect to podman|unable to connect to podman/i,
  read: (answer) =>
    entriesOf(JSON.parse(answer)).map((entry) =>
      containerOf({
        name: entry.Names?.[0],
        labels: entry.Labels ?? {},
        entry,
        made: entry.Created ?? entry.CreatedAt,
      }),
    ),
};
