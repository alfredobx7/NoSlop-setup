import { AGENT_FOLDERS, SETTINGS_FILE } from './settings.mjs';

const named = (list, text) => list.map(({ from, file }) => `${file === from ? file : `${from} -> ${file}`}: ${text}`);

const IS_NOT_CHECKED = /(^|\/)(dist|build|out|coverage|\.next|\.nuxt|\.svelte-kit|venv|\.venv|node_modules)\//;
const MAIN_BRANCH = /^(origin\/)?(main|master)$/;

function scriptsIn(text) {
  try {
    const { scripts, jest, vitest } = JSON.parse(text);
    return JSON.stringify({ scripts, jest, vitest });
  } catch {
    return text;
  }
}

function changedSettings(repository, settings, base, changes) {
  const changed = changes.filter(({ file, from }) => settings.isSettings(file) || settings.isSettings(from));
  const isFirstTime = repository.read(base, SETTINGS_FILE) === null;
  const isNew = ({ status, file }) => isFirstTime && status === 'A' && file.startsWith('checks/');
  const count = changed.filter(isNew).length;
  return [
    ...(count > 0 ? [`The checks are new in this project (${count} files).`] : []),
    ...named(
      changed.filter((change) => !isNew(change)),
      'the settings for the checks have changed',
    ),
  ];
}

function agentFiles(changes) {
  const [first, ...others] = changes
    .filter(({ status, file }) => status !== 'D' && AGENT_FOLDERS.test(file))
    .map(({ file }) => file);
  return first
    ? [
        `${first}${others.length > 0 ? ` and ${others.length} more` : ''}: in an agent folder, so not linted and not counted as code or tests`,
      ]
    : [];
}

export function thingsToLookAt(repository, settings, base, changes) {
  const isPackageWithNewScripts = ({ status, from, file }) =>
    /(^|\/)package\.json$/.test(file) &&
    status === 'M' &&
    scriptsIn(repository.read(base, from)) !== scriptsIn(repository.read(repository.tree ?? 'HEAD', file));
  const localAttributes = repository.hasLocalAttributes()
    ? ['.git/info/attributes: rules outside the commit can change what the checks see']
    : [];
  return [
    ...(MAIN_BRANCH.test(settings.base) ? [] : [`This change is compared with ${settings.base}, not with main.`]),
    ...localAttributes,
    ...agentFiles(changes),
    ...changedSettings(repository, settings, base, changes),
    ...named(changes.filter(isPackageWithNewScripts), 'the commands in package.json have changed'),
    ...named(
      changes.filter(({ status, from }) => status === 'D' && settings.isTest(from)),
      'an old test is deleted',
    ),
    ...named(
      changes.filter(({ status, from, file }) => status === 'R' && settings.isTest(from) && !settings.isTest(file)),
      'an old test no longer runs',
    ),
    ...named(
      changes.filter(({ status, file }) => status !== 'D' && settings.isCode(file) && IS_NOT_CHECKED.test(file)),
      'not checked, because the folder is for built files',
    ),
    ...named(
      changes.filter(
        ({ status, from, onlyMoved }) => ['M', 'R'].includes(status) && !onlyMoved && settings.isTest(from),
      ),
      'an old test is edited',
    ),
  ];
}
