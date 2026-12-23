import { asObject } from '../text-files.mjs';
import { detail, group, listOf, OFF, ON, PROBLEM, row, UNKNOWN } from '../rows.mjs';
import { compareForNode, compareForPython, OTHER } from '../packages/versions.mjs';
import { NODE_MANAGERS, nodeManagers, wantedManager } from './package-managers.mjs';

const TITLES = {
  git: 'git',
  node: 'Node.js',
  gitleaks: 'gitleaks',
  python: 'Python',
  uv: 'uv',
  gh: 'GitHub CLI',
  claude: 'Claude Code',
  codex: 'Codex',
};
const ABOUT = {
  git: 'Keeps the history of the code. The checks need it',
  node: 'Runs the checks',
  gitleaks: 'Looks for secrets',
  python: 'Runs the Python code',
  uv: 'Installs Python packages',
  gh: 'Talks to GitHub from the terminal',
  claude: 'An agent that writes code',
  codex: 'An agent that writes code',
};
const NODE_FILES = ['.nvmrc', '.node-version'];
const PYTHON_FILE = '.python-version';

const hasPython = (project) => project.files().some((file) => /\.py$|(^|\/)pyproject\.toml$/.test(file));

function programNames(project) {
  const python = hasPython(project) ? ['python', 'uv'] : [];
  return ['git', 'node', ...nodeManagers(project), 'gitleaks', ...python, 'gh', 'claude', 'codex'];
}

function wantedNode(project) {
  const { engines } = asObject(project.readObject('package.json'));
  const files = NODE_FILES.map((file) => [file, project.readIfThere(file)?.trim()]);
  return [['engines in package.json', asObject(engines).node], ...files].filter(([, version]) => version);
}

function wantedVersions(project, name) {
  if (name === 'node') {
    return wantedNode(project);
  }
  if (name === 'python') {
    return [[PYTHON_FILE, project.readIfThere(PYTHON_FILE)?.trim()]].filter(([, version]) => version);
  }
  const manager = NODE_MANAGERS.includes(name) ? wantedManager(project) : null;
  return manager?.name === name ? [['packageManager in package.json', manager.version]] : [];
}

function readOr(otherwise, read) {
  try {
    return read();
  } catch {
    return otherwise;
  }
}

function neededPrograms({ settings, checkTools }) {
  const { settings: known } = settings();
  if (!known) {
    return ['git', 'node'];
  }
  const commands = [
    known.tests.all,
    ...known.tests.file,
    known.build ?? '',
    ...known.ownChecks.map(({ command }) => command),
  ];
  const inCommands = [...NODE_MANAGERS, 'uv', 'python'].filter((name) =>
    commands.some((command) => new RegExp(`(^|[\\s;&|])${name}3?(?=$|[\\s;&|])`).test(command)),
  );
  const forTools = readOr([], checkTools).flatMap(({ group: kind }) => (kind === 'npm' ? ['pnpm'] : ['python']));
  return ['git', 'node', ...inCommands, ...forTools, ...(known.tools.includes('gitleaks') ? ['gitleaks'] : [])];
}

function stateOf({ version, isMissing, problem }, isNeeded) {
  if (version) {
    return { state: ON, reason: '' };
  }
  return isMissing
    ? {
        state: isNeeded ? PROBLEM : OFF,
        reason: isNeeded ? 'Not installed on this computer, but the checks need it' : 'Not installed on this computer',
      }
    : { state: UNKNOWN, reason: problem };
}

function isOtherThanWanted(name, wanted, version) {
  const compare =
    name === 'python'
      ? (range) => compareForPython(`==${range}.*`, version)
      : (range) => compareForNode(range, version);
  return Boolean(version) && wanted.some(([, range]) => compare(range) === OTHER);
}

const MAY_SWITCH =
  'This is another version than the project asks for. A version manager can switch inside the project, and this page cannot see that';

function programRow(context, name, needed) {
  const { project, programs } = context;
  const usesOther = name === 'python' && !programs.python?.version && programs.python3?.version;
  const answer = usesOther ? programs.python3 : programs[name];
  const wanted = readOr([['package.json', 'not known, the file could not be read']], () =>
    wantedVersions(project, name),
  );
  const { state, reason } = isOtherThanWanted(name, wanted, answer.version)
    ? { state: UNKNOWN, reason: MAY_SWITCH }
    : stateOf(answer, needed.includes(name));
  const about = ABOUT[name] ?? 'Installs the packages of the project';
  const wants = wanted.map(([place, version]) => `${version} (${place})`).join(' and ');
  return row(TITLES[name] ?? name, state, {
    version: answer.version ?? null,
    summary: [reason, about, wants && `The project asks for ${wants}`].filter(Boolean).join('. '),
    source: answer.asked,
    details: [
      detail(
        'Versions',
        listOf([
          `Installed: ${answer.version ?? reason}`,
          ...wanted.map(([place, version]) => `Wanted: ${version}, from ${place}`),
        ]),
      ),
    ],
  });
}

function namesShown(context) {
  return [...new Set([...programNames(context.project), ...neededPrograms(context)])];
}

export function namesToAsk(context, known) {
  const shown = namesShown(context);
  return known.filter((name) => !NODE_MANAGERS.includes(name) || shown.includes(name));
}

export const programGroups = (context) => [
  group('Programs', 'the version is what each program answers in your home folder', () => {
    const needed = neededPrograms(context);
    return namesShown(context).map((name) => programRow(context, name, needed));
  }),
];
