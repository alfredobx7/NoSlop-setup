import { asObject } from '../text-files.mjs';
import { parseToml } from '../toml.mjs';
import { findEnvironment, plainName } from './python-installed.mjs';
import { parseRequirement, readRequirementLines } from './requirements.mjs';
import { compareForPoetry, compareForPython } from './versions.mjs';

const PROJECT_FILE = /(^|\/)pyproject\.toml$/;
const REQUIREMENTS = /(^|\/)(requirements[^/]*\.txt|requirements\/[^/]+\.txt)$/;
const USUAL_GROUP = 'dev';

const asList = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []);

const parsed = (list, group, isNeeded) =>
  asList(list).map((text) => ({
    ...(parseRequirement(text) ?? { text, problem: 'This page does not understand this line' }),
    group,
    isNeeded,
  }));

function fromProject({ dependencies, dynamic, 'optional-dependencies': optional }) {
  const isDynamic = asList(dynamic).includes('dependencies');
  return [
    ...(isDynamic
      ? [
          {
            text: 'dynamic',
            group: 'dependency',
            problem: 'The dependencies are worked out when the project is built, so they are not in this file',
          },
        ]
      : []),
    ...parsed(dependencies, 'dependency', true),
    ...Object.entries(asObject(optional)).flatMap(([name, list]) => parsed(list, `optional, ${name}`, false)),
  ];
}

const fromPoetry = (table, group, isNeeded) =>
  Object.entries(asObject(table))
    .filter(([name]) => plainName(name) !== 'python')
    .map(([name, value]) => {
      const { version, optional, markers, git, path, url } =
        typeof value === 'string' ? { version: value } : asObject(value);
      return {
        name,
        wanted: String(version ?? git ?? path ?? url ?? 'several versions'),
        compare: compareForPoetry,
        marker: markers ?? '',
        group: optional ? 'optional' : group,
        isNeeded: isNeeded && !optional,
      };
    });

const includedIn = (items) =>
  (Array.isArray(items) ? items : []).map((item) => asObject(item)['include-group']).filter(Boolean);

function withIncluded(groups, names, found = new Set()) {
  for (const name of names.map(plainName).filter((one) => !found.has(one))) {
    found.add(name);
    const items = Object.entries(groups).find(([key]) => plainName(key) === name)?.[1];
    withIncluded(groups, includedIn(items), found);
  }
  return found;
}

function fromGroups(groups, usual) {
  const names = Object.keys(groups);
  const needed = withIncluded(groups, usual === 'all' ? names : asList(usual));
  const known = names.map(plainName);
  return Object.entries(groups).flatMap(([name, items]) => [
    ...parsed(items, name, needed.has(plainName(name))),
    ...includedIn(items)
      .filter((other) => !known.includes(plainName(other)))
      .map((other) => ({ text: other, group: name, problem: 'This group is included, but it does not exist' })),
  ]);
}

function entriesInProjectFile(text) {
  const { project, tool, 'dependency-groups': groups } = parseToml(text);
  const poetry = asObject(asObject(tool).poetry);
  return [
    ...fromProject(asObject(project)),
    ...fromGroups(asObject(groups), asObject(asObject(tool).uv)['default-groups'] ?? [USUAL_GROUP]),
    ...parsed(asObject(asObject(tool).uv)['dev-dependencies'], USUAL_GROUP, true),
    ...fromPoetry(poetry.dependencies, 'dependency', true),
    ...fromPoetry(poetry['dev-dependencies'], USUAL_GROUP, true),
    ...Object.entries(asObject(poetry.group)).flatMap(([name, { dependencies, optional }]) =>
      fromPoetry(dependencies, name, !optional),
    ),
  ];
}

function withInstalled(entry, file, environment) {
  const problem = environment
    ? environment.packages
      ? null
      : `${environment.name} has no folder for packages, so the installed version is not known`
    : 'There is no .venv or venv here, so the installed version is not known';
  const version = environment?.packages?.get(plainName(entry.name ?? ''));
  return {
    compare: compareForPython,
    ...entry,
    file,
    installed: version ? { version, path: environment.name } : problem ? { problem } : null,
  };
}

export function readPythonPackages(project) {
  const files = project.files().filter((file) => PROJECT_FILE.test(file) || REQUIREMENTS.test(file));
  return files.map((file) => {
    try {
      const text = project.read(file);
      const found = PROJECT_FILE.test(file)
        ? entriesInProjectFile(text)
        : readRequirementLines(file, text, (name) => files.includes(name)).map((entry) => ({
            group: 'dependency',
            isNeeded: true,
            ...entry,
          }));
      const environment = findEnvironment(project, file);
      return { file, entries: found.map((entry) => withInstalled(entry, file, environment)), problem: null };
    } catch ({ message }) {
      return { file, entries: [], problem: message };
    }
  });
}
