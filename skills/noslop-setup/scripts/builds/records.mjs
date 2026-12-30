import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, writeWhole } from '../../templates/shared/checks/files.mjs';
import { makeNewFile } from '../../templates/shared/checks/gatekeeper/new-file.mjs';

const folderOf = ({ commonFolder }) => join(commonFolder, 'noslop', 'builds');
const fileOf = (repository, name) => join(folderOf(repository), `${name}.json`);
const turnFile = ({ commonFolder }) => join(commonFolder, 'noslop', 'build-turn.json');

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

function isAlive(id) {
  try {
    return process.kill(id, 0);
  } catch (error) {
    return error.code === 'EPERM';
  }
}

export function whoseTurn(repository) {
  const turn = readJson(turnFile(repository));
  return turn && isAlive(turn.id) ? turn.name : null;
}

export function claimTurn(repository, name, id = process.pid) {
  const file = turnFile(repository);
  if (!whoseTurn(repository)) rmSync(file, { force: true });
  if (!makeNewFile(file, JSON.stringify({ name, id }))) return null;
  return () => rmSync(file, { force: true });
}
