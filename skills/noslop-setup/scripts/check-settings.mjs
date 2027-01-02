import { Repository } from '../templates/shared/checks/git.mjs';
import { sandboxSettings } from './sandbox-choice.mjs';
import { parse, write } from './merge.mjs';

const DEFAULT_BASE = 'origin/main';
const SETTINGS = 'checks/settings.json';
const PRIVATE_TOOLS = 'checks/tools.json';

const PACKAGE_LIST = /(^|\/)package\.json$/i;
const USES_PACKAGES = ['web', 'typescript'];

const startsEmpty = ({ isCopy, project, kinds }) =>
  Boolean(isCopy) &&
  kinds.some((kind) => USES_PACKAGES.includes(kind)) &&
  !new Repository(project).filesNow().some((file) => PACKAGE_LIST.test(file));

const toText = (value) => `${JSON.stringify(value, null, 2)}\n`;

function readOwnCheck(text) {
  const [name, ...command] = text.split('=');
  if (!name.trim() || command.join('=').trim() === '') {
    throw new Error('Write --own-check "<name>=<command>", such as "Project lint=npm run lint".');
  }
  return { name: name.trim(), command: command.join('=').trim() };
}

function givenSettings(options) {
  const {
    'own-check': ownChecks,
    'own-hooks': ownHooks,
    tools,
    tests,
    'test-file': testFile,
    build,
    base,
    screenshots,
    hooks,
  } = options;
  return {
    ...(base ? { base } : {}),
    tools,
    ...(hooks ? { hooks } : {}),
    tests: { all: tests, file: testFile.split(' ') },
    ...(build ? { build } : {}),
    ...(ownHooks ? { ownHooks } : {}),
    ...(ownChecks.length > 0 ? { ownChecks: ownChecks.map(readOwnCheck) } : {}),
    ...(screenshots ? { screenshots } : {}),
  };
}

function chosenSandbox({ project, sandbox, ...options }, old = null) {
  if (!sandbox) {
    return {};
  }
  const chosen = sandboxSettings(
    project,
    sandbox,
    {
      image: options['sandbox-image'],
      setup: options['sandbox-setup'],
      install: options['sandbox-install'],
    },
    old,
    startsEmpty({ project, ...options }),
  );
  return chosen || old ? { sandbox: chosen } : {};
}

function changeSettings(text, given, options) {
  const old = parse(text, SETTINGS);
  const newChecks = given.ownChecks ?? [];
  const oldChecks = (Array.isArray(old.ownChecks) ? old.ownChecks : []).map(
    (check) => newChecks.find(({ name }) => name === check.name) ?? check,
  );
  const ownChecks = [...oldChecks, ...newChecks.filter((check) => !oldChecks.includes(check))];
  const changed = {
    ...old,
    ...given,
    ...chosenSandbox(options, old.sandbox),
    tests: { ...old.tests, ...given.tests },
    ...(ownChecks.length > 0 ? { ownChecks } : {}),
  };
  return JSON.stringify(changed) === JSON.stringify(old) ? text : write(changed, text);
}

export function settingsFile(options) {
  const given = givenSettings(options);
  const whole = toText({
    base: DEFAULT_BASE,
    ...given,
    ...chosenSandbox(options),
    ...(startsEmpty(options) ? { startsEmpty: true } : {}),
    screenshots: Boolean(given.screenshots),
  });
  return {
    file: SETTINGS,
    change: (text) => (text !== null && options.toolsAreChosen ? changeSettings(text, given, options) : whole),
    isWhole: !options.toolsAreChosen,
  };
}

function changeVersions(text, listed) {
  const old = parse(text, PRIVATE_TOOLS);
  const versions = Object.entries(listed).map(([kind, packages]) => [
    kind,
    Object.fromEntries(Object.entries(packages).map(([name, version]) => [name, old[kind]?.[name] ?? version])),
  ]);
  return toText(Object.fromEntries(versions));
}

export const privateToolsFile = ({ toolsAreChosen }, listed) => ({
  file: PRIVATE_TOOLS,
  change: (text) => (text !== null && toolsAreChosen ? changeVersions(text, listed) : toText(listed)),
  isWhole: !toolsAreChosen,
});
