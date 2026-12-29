import { join } from 'node:path';
import { readJson } from '../files.mjs';
import { Stop } from './stop.mjs';

export const PERSONAL_HOOK_FILES = ['.claude/settings.local.json', '.codex/hooks.json'];

const keepsChoicesHere = (repository) =>
  readJson(join(repository.commonFolder, 'noslop', 'setup.json'))?.records?.consent?.choices === 'personal';

const isShared = (repository, file) =>
  repository.git('log', '--remotes', '--max-count=1', '--format=%H', '--', file) !== '';

const adviceFor = (repository, file) =>
  isShared(repository, file)
    ? `The project already shares ${file}, and your choices are only for this computer. Take your change to it out of the commits that are not pushed yet, and leave the file as the project has it.`
    : `${file} is only for this computer. Take it out of the commits that are not pushed yet: git rm --cached ${file}, and make the commit again.`;

export function stopPersonalFiles(repository, files) {
  const personal = PERSONAL_HOOK_FILES.filter((file) => files.includes(file));
  if (personal.length > 0 && keepsChoicesHere(repository)) {
    throw new Stop(['The push is stopped.', ...personal.map((file) => adviceFor(repository, file))].join(' '));
  }
}
