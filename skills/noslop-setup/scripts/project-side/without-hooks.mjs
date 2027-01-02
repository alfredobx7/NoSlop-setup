import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { writeWhole } from '../../templates/shared/checks/files.mjs';

const fileOf = ({ commonFolder }) => join(commonFolder, 'noslop', 'without-hooks.json');

export const goesWithoutHooks = (project) => existsSync(fileOf(project));
export const forgetWithoutHooks = (project) => rmSync(fileOf(project), { force: true });

export function goWithoutHooks(project, { answer }) {
  const words = answer?.trim();
  if (!words) throw new Error('Give the exact answer of the user with --answer.');
  writeWhole(fileOf(project), `${JSON.stringify({ words }, null, 2)}\n`);
  return 'Saved. The hooks of the project stay as they are, and git does not stop a push of code that was not approved there. Now run flow.mjs status.';
}
