import { LOCK_FILES, NODE_MANAGERS, nodeManagers, wantedManager } from '../programs/package-managers.mjs';
import { detail, group, groupsOf, listOf, nothing, OFF, ON, PROBLEM, row, UNKNOWN } from '../rows.mjs';
import { fitOf, FITS, OTHER } from './versions.mjs';

const OTHER_MANIFESTS =
  /(^|\/)(go\.mod|Cargo\.toml|Gemfile|composer\.json|[^/]+\.csproj|pom\.xml|build\.gradle(\.kts)?|Pipfile|setup\.py)$/;

function stateOfInstalled(entry, advice) {
  const { installed, wanted, marker } = entry;
  const fit = fitOf(entry);
  if (fit === FITS) {
    return { state: ON, text: '' };
  }
  if (fit === OTHER && !marker) {
    return {
      state: PROBLEM,
      text: `Version ${installed.version} is installed, but ${wanted} is wanted. ${advice}`,
    };
  }
  return {
    state: UNKNOWN,
    text:
      fit === OTHER
        ? `Version ${installed.version} is installed. ${wanted} is only wanted when ${marker}`
        : `Version ${installed.version} is installed, but this page cannot tell if it is a version that is wanted`,
  };
}

function stateOf(entry, advice) {
  const { installed, isNeeded, marker } = entry;
  if (installed?.problem) {
    return { state: UNKNOWN, text: installed.problem };
  }
  if (installed) {
    return stateOfInstalled(entry, advice);
  }
  if (marker && isNeeded) {
    return {
      state: UNKNOWN,
      text: `Not installed. Only wanted when ${marker}, and this page does not know if that is so here`,
    };
  }
  return isNeeded ? { state: PROBLEM, text: `Not installed. ${advice}` } : { state: OFF, text: 'Not installed' };
}

export function packageRow(entry, advice, nameOf) {
  const { name, text, problem, group: kind, wanted, installed, file } = entry;
  if (problem) {
    return row(text, UNKNOWN, { summary: `${kind}. ${problem}`, source: file });
  }
  const { state, text: reason } = stateOf(entry, advice);
  const wants = `${kind}, wants ${wanted || 'any version'}`;
  return row(name, state, {
    version: installed?.version ?? null,
    summary: reason ? `${wants}. ${reason}` : wants,
    source: file,
    details: [
      detail(
        'Versions',
        listOf([
          `Wanted: ${wanted || 'any version'}`,
          `Installed: ${installed?.version ?? (installed?.problem || 'not installed')}`,
          ...(installed?.path ? [`Found in: ${nameOf(installed.path)}`] : []),
          ...(entry.marker ? [`Only wanted when: ${entry.marker}`] : []),
        ]),
      ),
    ],
  });
}

function fileGroup({ file, entries, problem }, advice, nameOf) {
  return group(file, problem ? '' : 'the version to the right is the one that is installed', () => {
    if (problem) {
      return [row(file, PROBLEM, { summary: `Could not be read: ${problem}`, source: file })];
    }
    return entries.length > 0
      ? entries.map((entry) => packageRow(entry, advice, nameOf))
      : [nothing('No packages', 'This file asks for no packages', file)];
  });
}

const nameIn = (file) => file.split('/').at(-1);

function lockRows(project) {
  return project
    .files()
    .filter((file) => nameIn(file) in LOCK_FILES)
    .map((file) =>
      row(file, ON, { summary: `Locks the exact versions, for ${LOCK_FILES[nameIn(file)]}`, source: file }),
    );
}

function managerRow(project) {
  const wanted = wantedManager(project);
  const managers = nodeManagers(project);
  if (wanted) {
    return row(wanted.name ?? wanted.text, ON, {
      summary: `The project asks for ${wanted.text}`,
      source: 'package.json',
    });
  }
  const locks = project.files().filter((file) => NODE_MANAGERS.includes(LOCK_FILES[nameIn(file)]));
  const names = managers.length > 0 ? managers : [...new Set(locks.map((file) => LOCK_FILES[nameIn(file)]))];
  return names.length > 0
    ? row(names.join(', '), ON, { summary: 'Known from the lock file', source: locks[0] ?? '' })
    : row('Package manager', UNKNOWN, {
        summary: 'Neither packageManager in package.json nor a lock file says which one it is',
      });
}

function managerRows({ project, node, python }) {
  const locks = lockRows(project);
  const hasPackages = [...node(), ...python()].some(({ entries }) => entries.length > 0);
  return [
    ...(node().length > 0 ? [managerRow(project)] : []),
    ...(locks.length === 0 && hasPackages
      ? [nothing('No lock file', 'Another computer can get other versions of the packages')]
      : locks),
  ];
}

const otherRows = (project) =>
  project
    .files()
    .filter((file) => OTHER_MANIFESTS.test(file))
    .map((file) => row(file, UNKNOWN, { summary: 'This page does not read this kind of file yet', source: file }));

export function packageGroups({ project, node, python, checkTools }) {
  const nameOf = (path) => project.nameOf(path);
  const files = (title, read, advice) => groupsOf(title, () => read().map((file) => fileGroup(file, advice, nameOf)));
  const groups = [
    group('Package manager and lock files', '', () => managerRows({ project, node, python })),
    ...files('package.json', node, 'Install the packages of the project'),
    ...files('Python packages', python, 'Install the Python packages again'),
    group('checks/tools.json', 'tools that only the checks use, outside the packages of the project', () =>
      checkTools().map((entry) => packageRow(entry, 'Run node checks/install-tools.mjs', nameOf)),
    ),
    group('Other languages', '', () => otherRows(project)),
  ].filter(({ rows }) => rows.length > 0);
  return groups.length > 0
    ? groups
    : [group('Packages', '', () => [nothing('No packages', 'No file in the project lists packages')])];
}
