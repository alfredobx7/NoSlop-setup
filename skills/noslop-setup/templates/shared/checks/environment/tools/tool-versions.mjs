import { AREAS } from './known-tools.mjs';
import { findCheckPackage, findCheckRuff } from '../packages/check-tools.mjs';

export const CHECKS = {
  biome: {
    title: 'Biome',
    package: '@biomejs/biome',
    areas: ['Lint, JavaScript and TypeScript', 'Lint, CSS', 'Lint, HTML'],
  },
  'biome-format': { title: 'Biome', package: '@biomejs/biome', areas: ['Formatting, JavaScript, TypeScript and CSS'] },
  'ast-grep': {
    title: 'ast-grep',
    package: '@ast-grep/cli',
    areas: ['Rule against comments'],
    files: /^sgconfig\.ya?ml$/,
  },
  typescript: { title: 'TypeScript', package: 'typescript', areas: ['Types, TypeScript'] },
  pyright: { title: 'Pyright', package: 'pyright', areas: ['Types, Python'] },
  ruff: { title: 'Ruff', areas: ['Lint, Python'] },
  'ruff-format': { title: 'Ruff', areas: ['Formatting, Python'] },
  gitleaks: { title: 'gitleaks', program: 'gitleaks', areas: ['Protection against leaked secrets'] },
};
const PART_OF = { "Node's test runner": 'node', unittest: 'python', gitleaks: 'gitleaks' };

const known = (title) => AREAS.flatMap(({ tools }) => tools.filter(({ name }) => name === title));
const packagesOf = (title) => new Set(known(title).flatMap(({ packages = [] }) => packages));

export function settingsFilesOf(check, files) {
  const patterns = [CHECKS[check].files, ...known(CHECKS[check].title).map((tool) => tool.files)].filter(Boolean);
  return files.filter((file) => patterns.some((pattern) => pattern.test(file)));
}

const installedProgram = (name, programs) => {
  const program = programs[name] ?? programs[`${name}3`];
  return program?.version
    ? { version: program.version, path: program.asked }
    : program?.problem
      ? { problem: program.problem }
      : null;
};

export function versionForChecks({ project, programs }, check) {
  const { package: name, program } = CHECKS[check];
  if (program) {
    return installedProgram(program, programs);
  }
  return name ? findCheckPackage(project, name) : findCheckRuff(project, programs);
}

export function versionsInProject({ node, python, programs }, title) {
  const names = packagesOf(title);
  const entries = [...node(), ...python()].flatMap(({ entries: found }) => found).filter(({ name }) => names.has(name));
  if (entries.length === 0 && PART_OF[title]) {
    const installed = installedProgram(PART_OF[title], programs);
    return { entries: [], installed: installed ? [installed] : [] };
  }
  return { entries, installed: entries.map(({ installed }) => installed).filter(Boolean) };
}
