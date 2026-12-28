import { posix } from 'node:path';
import { readAreas } from '../templates/shared/checks/environment/tools/tool-areas.mjs';
import { GIT, hooksIn } from '../templates/shared/checks/hooks/catalog.mjs';
import { readSettings, SETTINGS_FILE, SettingsError } from '../templates/shared/checks/settings.mjs';

const MOST_PLACES = 3;
const GIT_HOOKS = 'Git hooks';
const shorten = (places) =>
  `${places.slice(0, MOST_PLACES).join(', ')}${places.length > MOST_PLACES ? ` and ${places.length - MOST_PLACES} more` : ''}`;

function settingsOf(files, read) {
  if (!files.includes(SETTINGS_FILE)) {
    return { settings: null, problems: [] };
  }
  try {
    return { settings: readSettings(read(SETTINGS_FILE)), problems: [] };
  } catch (error) {
    if (error instanceof SettingsError) {
      return { settings: null, problems: [`  ${error.message}`] };
    }
    throw error;
  }
}

function ourHooks({ ours, areOurs }, settings) {
  if (areOurs) {
    return [{ name: 'NoSlop', places: ours.length > 0 ? ours : [SETTINGS_FILE] }];
  }
  return settings && hooksIn(settings.hooks, GIT).length > 0
    ? [{ name: 'NoSlop, but NOT turned on', places: [SETTINGS_FILE] }]
    : [];
}

function isNamedAlready(found, folder) {
  const folders = found.flatMap(({ places }) => places.map((place) => posix.dirname(place)));
  return folders.some((named) => named !== '.' && `${folder}/`.startsWith(`${named}/`));
}

function activeHooks(gitHooks, settings, found) {
  const { others, place, folder } = gitHooks;
  const isNew = others.length > 0 && !isNamedAlready(found, folder);
  return [...ourHooks(gitHooks, settings), ...(isNew ? [{ name: `Hooks in ${place}`, places: others }] : [])];
}

export function describeEnvironment(files, read, gitHooks) {
  const { settings, problems } = settingsOf(files, read);
  const areas = readAreas({ files: () => files, read }, { settings }).areas.map((area) =>
    area.name === GIT_HOOKS
      ? { ...area, found: [...activeHooks(gitHooks, settings, area.found), ...area.found] }
      : area,
  );
  const line = ({ name, found }) =>
    `  ${name}: ${found.map((tool) => `${tool.name} (${shorten(tool.places)})`).join(', ')}`;
  const here = areas.filter(({ found }) => found.length > 0);
  const missing = areas.filter(({ found }) => found.length === 0);
  return [
    'What the project already has. Show this to the user first:',
    ...(here.length > 0 ? here.map(line) : ['  nothing was found']),
    ...problems,
    '',
    'Not found. Look for it yourself before you call it missing. We recommend:',
    ...(missing.length > 0
      ? missing.map(({ name, recommended }) => `  ${name}: ${recommended}`)
      : ['  nothing, every area is covered']),
  ];
}
