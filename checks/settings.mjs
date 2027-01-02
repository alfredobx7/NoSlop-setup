import { HOOK_NAMES, HOOKS_WITHOUT_A_LIST } from './hooks/catalog.mjs';

export const SETTINGS_FILE = 'checks/settings.json';
export const TOOL_NAMES = [
  'biome',
  'ast-grep',
  'typescript',
  'pyright',
  'ruff',
  'gitleaks',
  'biome-format',
  'ruff-format',
];

const FOLDER_INSIDE = /^(?!\.git(\/|$))(?!\.\.?(\/|$))[\w.-]+(\/(?!\.\.?(\/|$))[\w.-]+)*$/;
export const ENGLISH = 'English';
const ANY_LANGUAGE = 'any';
const MINUTES_IN_A_DAY = 1440;

const DEFAULTS = {
  base: 'origin/main',
  testFiles: '(^|/)(test_[^/]+|[^/]+_test)\\.py$|\\.(test|spec)\\.[cm]?[jt]sx?$',
  codeFiles: '\\.([cm]?[jt]sx?|py|vue|svelte)$',
  settingsFiles:
    '(^|/)(biome\\.jsonc?|ruff\\.toml|\\.ruff\\.toml|pyproject\\.toml|pyrightconfig\\.json|tsconfig[^/]*\\.json|sgconfig\\.yml|\\.?gitleaks\\.toml|\\.gitleaksignore|eslint\\.config\\.[^/]+)$|^(\\.githooks|\\.github/workflows)/',
  build: null,
  sandbox: null,
  alsoCopy: [],
  ownChecks: [],
  ownHooks: null,
  hooks: HOOKS_WITHOUT_A_LIST,
  openLog: true,
  mostMinutes: 30,
  screenshots: false,
  findingsIssue: false,
  pullRequestLanguage: ENGLISH,
  visibleFiles: '\\.(css|scss|sass|less|html|jsx|tsx|vue|svelte|astro)$',
  mostCodeLines: 400,
  notCountedFiles: '(^|/)(tests?|__tests__|docs?|lint)/',
};

export const SANDBOX_PROGRAMS = ['docker', 'podman'];

export const AGENT_FOLDERS = /^\.(claude|agents|cursor|grok|opencode)\//;

const OTHER_CODE = /\.(sh|bash|ps1|psm1|bat|cmd|sql|graphql|go|rs|java|kts?|cs|rb|php|swift|dart|c|cc|cpp|h|hpp)$/i;

const ALWAYS_SETTINGS =
  /(^|\/)(\.gitignore|\.ignore|\.gitattributes|pytest\.ini|tox\.ini|setup\.cfg|conftest\.py|(vitest|jest|vite|playwright)\.config\.[^/]+)$|^checks\/(?!.*\.test\.mjs$)/;

export class SettingsError extends Error {}

const isOneLine = (value) => typeof value === 'string' && value.trim() !== '' && !/[\r\n]/.test(value);

export const isSandbox = ({ program, image, setup, install, toolsOnComputer = false }) =>
  SANDBOX_PROGRAMS.includes(program) &&
  isOneLine(image) &&
  typeof toolsOnComputer === 'boolean' &&
  [setup, install].every((command) => command === undefined || isOneLine(command));

function patternFrom(name, text) {
  try {
    return new RegExp(text);
  } catch (error) {
    throw new SettingsError(`"${name}" in ${SETTINGS_FILE} is not a valid pattern: ${error.message}`);
  }
}

export function readSettings(text) {
  if (text === null) {
    throw new SettingsError(`${SETTINGS_FILE} does not exist in the commit. Create it, or run noslop-setup.`);
  }
  let given;
  try {
    given = JSON.parse(text);
  } catch (error) {
    throw new SettingsError(`${SETTINGS_FILE} could not be read: ${error.message}`);
  }
  const unknown = [given?.tools ?? []].flat().filter((name) => !TOOL_NAMES.includes(name));
  if (
    !Array.isArray(given?.tools) ||
    (given.tools.length === 0 && !(given.ownChecks?.length > 0)) ||
    unknown.length > 0
  ) {
    throw new SettingsError(
      `${SETTINGS_FILE} needs "tools", a list with one or more of: ${TOOL_NAMES.join(', ')}. It may be empty only when "ownChecks" has a check.${unknown.length > 0 ? ` Unknown: ${unknown.join(', ')}.` : ''}`,
    );
  }
  if (
    typeof given.tests?.all !== 'string' ||
    given.tests.all.trim() === '' ||
    !Array.isArray(given.tests?.file) ||
    given.tests.file.length === 0
  ) {
    throw new SettingsError(
      `${SETTINGS_FILE} needs "tests" with "all", the command that runs every test, and "file", the program and arguments that run one test file, such as ["node", "--test"].`,
    );
  }
  const atOnce = given.tests.atOnce ?? 1;
  if (!Number.isInteger(atOnce) || atOnce < 1) {
    throw new SettingsError(
      `"tests.atOnce" in ${SETTINGS_FILE} is how many test files may run at the same time. It must be a whole number from 1.`,
    );
  }
  const settings = { ...DEFAULTS, ...given, tests: { ...given.tests, atOnce } };
  if (
    typeof settings.mostMinutes !== 'number' ||
    !(settings.mostMinutes > 0 && settings.mostMinutes <= MINUTES_IN_A_DAY)
  ) {
    throw new SettingsError(
      `"mostMinutes" in ${SETTINGS_FILE} is how long one command may run. It must be a number above 0, and at most ${MINUTES_IN_A_DAY}.`,
    );
  }
  if (
    !Array.isArray(settings.ownChecks) ||
    !settings.ownChecks.every((check) => typeof check?.name === 'string' && typeof check?.command === 'string')
  ) {
    throw new SettingsError(`"ownChecks" in ${SETTINGS_FILE} is a list, where each entry has "name" and "command".`);
  }
  if (settings.ownHooks !== null && (typeof settings.ownHooks !== 'string' || !FOLDER_INSIDE.test(settings.ownHooks))) {
    throw new SettingsError(`"ownHooks" in ${SETTINGS_FILE} is a folder inside the project, such as .githooks.`);
  }
  if (settings.sandbox !== null && !isSandbox(settings.sandbox)) {
    throw new SettingsError(
      `"sandbox" in ${SETTINGS_FILE} needs "program", which is ${SANDBOX_PROGRAMS.join(' or ')}, and "image", such as node:22-slim. "setup" and "install" are commands, or left out. "toolsOnComputer" is true or false.`,
    );
  }
  if (!Array.isArray(settings.hooks) || !settings.hooks.every((name) => HOOK_NAMES.includes(name))) {
    throw new SettingsError(`"hooks" in ${SETTINGS_FILE} is a list with any of: ${HOOK_NAMES.join(', ')}.`);
  }
  if (!Number.isInteger(settings.mostCodeLines) || settings.mostCodeLines < 1) {
    throw new SettingsError(
      `"mostCodeLines" in ${SETTINGS_FILE} is how many lines of code a pull request may change before it gets a warning. It must be a whole number from 1.`,
    );
  }
  if (![ENGLISH, ANY_LANGUAGE].includes(settings.pullRequestLanguage)) {
    throw new SettingsError(`"pullRequestLanguage" in ${SETTINGS_FILE} is "${ENGLISH}" or "${ANY_LANGUAGE}".`);
  }
  const matcher = (name) => {
    const pattern = patternFrom(name, settings[name]);
    return (file) => pattern.test(file) && !AGENT_FOLDERS.test(file);
  };
  const isTest = matcher('testFiles');
  const isNamedSettings = matcher('settingsFiles');
  const isSettings = (file) => (ALWAYS_SETTINGS.test(file) && !AGENT_FOLDERS.test(file)) || isNamedSettings(file);
  const isCode = matcher('codeFiles');
  const isVisible = matcher('visibleFiles');
  const isNotCounted = matcher('notCountedFiles');
  const countsAsCode = (file) =>
    (isCode(file) || isVisible(file) || OTHER_CODE.test(file)) &&
    !AGENT_FOLDERS.test(file) &&
    !isTest(file) &&
    !isSettings(file) &&
    !isNotCounted(file);
  return {
    ...settings,
    mostSeconds: settings.mostMinutes * 60,
    isTest,
    isSettings,
    countsAsCode,
    isVisible: (file) => isVisible(file) && !isTest(file),
    isCode: (file) => isCode(file) && !isTest(file) && !isSettings(file) && !/\.d\.[cm]?ts$/.test(file),
  };
}
