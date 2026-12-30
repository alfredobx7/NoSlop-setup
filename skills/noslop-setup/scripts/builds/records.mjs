import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, writeWhole } from '../../templates/shared/checks/files.mjs';

const folderOf = ({ commonFolder }) => join(commonFolder, 'noslop', 'builds');
const fileOf = (repository, name) => join(folderOf(repository), `${name}.json`);

export const readBuild = (repository, name) => readJson(fileOf(repository, name));
export const saveBuild = (repository, build) =>
  writeWhole(fileOf(repository, build.name), `${JSON.stringify(build, null, 2)}\n`);

export function allBuilds(repository) {
  mkdirSync(folderOf(repository), { recursive: true });
  return readdirSync(folderOf(repository))
    .filter((file) => file.endsWith('.json'))
    .map((file) => readJson(join(folderOf(repository), file)))
    .filter(Boolean);
}
