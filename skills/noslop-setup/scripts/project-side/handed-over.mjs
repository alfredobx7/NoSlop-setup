import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeWhole } from '../../templates/shared/checks/files.mjs';

const fileOf = ({ commonFolder }, commit) => join(commonFolder, 'noslop', 'handed-over', commit);

export const markHandedOver = (project, commit, ref) => writeWhole(fileOf(project, commit), ref);

export function isHandedOver(project, commit, ref) {
  const file = fileOf(project, commit);
  return existsSync(file) && readFileSync(file, 'utf8') === ref;
}
