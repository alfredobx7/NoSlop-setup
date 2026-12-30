import { join } from 'node:path';
import { readJson } from '../files.mjs';
import { Stop } from './stop.mjs';

export const PERSONAL_HOOK_FILES = ['.claude/settings.local.json', '.codex/hooks.json'];
export const CONNECTIONS = ['.mcp.json', '.codex/config.toml'];
const OUR_SERVER = 'scripts/builds/server.mjs';
const FULL_PLACE = /g=[\\"]+(?!\.(?:claude|agents)\/)[^\\"]/;

export const namesThisComputer = (text) => Boolean(text?.includes(OUR_SERVER)) && FULL_PLACE.test(text);

const keepsChoicesHere = (repository) =>
  readJson(join(repository.commonFolder, 'noslop', 'setup.json'))?.records?.consent?.choices === 'personal';

const isShared = (repository, file) =>
  repository.git('log', '--remotes', '--max-count=1', '--format=%H', '--', file) !== '';

const adviceFor = (repository, file) =>
  isShared(repository, file)
    ? `The project already shares ${file}, and your choices are only for this computer. Take your change to it out of the commits that are not pushed yet, and leave the file as the project has it.`
    : `${file} is only for this computer. Take it out of the commits that are not pushed yet: git rm --cached ${file}, and make the commit again.`;

const newTexts = (repository, commit, file) =>
  repository
    .git('log', '--full-history', '--format=%H', commit, '--not', '--remotes', '--', file)
    .split('\n')
    .filter(Boolean)
    .map((hash) => repository.read(hash, file));

export function stopPersonalFiles(repository, files, commit) {
  const connected = CONNECTIONS.filter((file) => files.includes(file))
    .map((file) => ({ file, texts: newTexts(repository, commit, file) }))
    .filter(({ texts }) => texts.some((text) => text?.includes(OUR_SERVER)));
  const hooks = PERSONAL_HOOK_FILES.filter((file) => files.includes(file));
  const personal = [...hooks, ...connected.map(({ file }) => file)];
  if (personal.length > 0 && keepsChoicesHere(repository)) {
    throw new Stop(['The push is stopped.', ...personal.map((file) => adviceFor(repository, file))].join(' '));
  }
  const full = connected.filter(({ texts }) => texts.some(namesThisComputer)).map(({ file }) => file);
  if (full.length > 0) {
    throw new Stop(
      `The push is stopped. ${full.join(' and ')} names a folder on this computer, in a commit that is not pushed yet. Add the skill to the project, run update-checks.mjs, and make those commits again.`,
    );
  }
}
