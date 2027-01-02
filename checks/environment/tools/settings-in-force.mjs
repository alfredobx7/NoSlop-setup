import { SETTINGS_FILE } from '../../settings.mjs';
import { detail, group, OFF, ON, PROBLEM, row } from '../rows.mjs';

const SETTINGS = {
  base: ['Compared with', 'The branch that a change is compared with'],
  tests: ['Tests', 'The command that runs every test'],
  build: ['Build', 'The command that builds the project'],
  sandbox: ['Sandbox', 'The closed container that lint, types, the build, the own checks and the tests run in'],
  mostMinutes: ['Longest time', 'How many minutes one command may run'],
  mostCodeLines: ['Largest pull request', 'How many lines of code a pull request may change before it gets a warning'],
  screenshots: ['Screenshots', 'A pull request that changes the look must have them'],
  findingsIssue: [
    'Issue with minor findings',
    'The minor findings that remain are also saved in one issue per pull request',
  ],
  pullRequestLanguage: ['Language of pull requests', 'The language of the description'],
  openLog: ['Open the dashboard', 'The dashboard opens by itself in the browser'],
  alsoCopy: ['Files outside git', 'They are copied in before the checks run'],
  ownHooks: ['Own git hooks', 'The folder with the hooks that the project had before'],
  testFiles: ['Test files', 'The pattern that says which files are tests'],
  codeFiles: ['Code files', 'The pattern that says which files are code'],
  settingsFiles: ['Settings files', 'The pattern that says which files are settings'],
  visibleFiles: ['Visible files', 'The pattern that says which files change the look'],
  notCountedFiles: ['Files that are not counted', 'They do not count in the size of a pull request'],
};

const textOf = (key, value) => {
  if (key === 'tests') {
    return value.all;
  }
  if (key === 'sandbox' && value) {
    return `${value.program}, ${value.image}${value.toolsOnComputer ? ', with lint, formatting and types on the computer' : ''}`;
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No';
  }
  return Array.isArray(value) ? value.join(', ') || 'None' : String(value ?? 'None');
};

const isOff = (value) => value === null || value === false || (Array.isArray(value) && value.length === 0);

export const settingGroups = ({ settings }) => [
  group('Settings of the checks', `what is in force now, from ${SETTINGS_FILE}`, () => {
    const { settings: known, given, isThere, problem } = settings();
    if (!known) {
      const summary = isThere ? problem : `This project has no ${SETTINGS_FILE}, so the NoSlop checks are not set up`;
      return [row(SETTINGS_FILE, isThere ? PROBLEM : OFF, { summary, source: SETTINGS_FILE })];
    }
    return Object.entries(SETTINGS).map(([key, [name, about]]) =>
      row(name, isOff(known[key]) ? OFF : ON, {
        summary: `${textOf(key, known[key])}${key in given ? '' : ' (the usual value)'}`,
        source: SETTINGS_FILE,
        details: [
          detail('What it is', about),
          detail(`"${key}" in ${SETTINGS_FILE}`, key in given ? JSON.stringify(given[key], null, 2) : 'Not set'),
        ],
      }),
    );
  }),
];
