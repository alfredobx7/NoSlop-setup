import { nodeTool, pythonTool } from './tool-places.mjs';

const ADVICE = 'This file is not formatted. Run node checks/format.mjs, and commit the result.';
const NOT_FORMATTED = 'unformatted';

const unformatted = (file) => ({ file, line: 1, rule: 'format', message: ADVICE, stops: true });

function readBiome({ stdout, stderr }) {
  if (!stdout.includes('{')) {
    throw new Error(stderr.trim());
  }
  const { diagnostics, summary } = JSON.parse(stdout.slice(stdout.search(/\{/)));
  const broken = diagnostics.find(({ category }) => /^(configuration|deserialize)/.test(category ?? ''));
  if (broken) {
    throw new Error(broken.message);
  }
  if (summary.changed + summary.unchanged === 0) {
    throw new Error(
      'the formatter is turned off in biome.json, or skips every file. Set "formatter": { "enabled": true }',
    );
  }
  return diagnostics.filter(({ category }) => category === 'format').map(({ location }) => unformatted(location.path));
}

export function readRuff({ exitCode, stdout, stderr }) {
  const hasNoFiles = exitCode === 0 && stdout.trim() === '';
  if (hasNoFiles) {
    return [];
  }
  if (!stdout.trim().startsWith('[')) {
    throw new Error(stderr.trim());
  }
  return JSON.parse(stdout)
    .filter(({ code, name }) => [code, name].includes(NOT_FORMATTED))
    .map(({ filename }) => unformatted(filename));
}

const biome = (project, ...args) => nodeTool(project, '@biomejs/biome', ['bin', 'biome'], 'format', ...args, '.');
const ruff = (project, ...args) => [pythonTool(project, 'ruff'), ['format', '--no-cache', ...args, '.']];

export const FORMAT_TOOLS = {
  'biome-format': {
    title: 'Biome format',
    command: (project) => biome(project, '--reporter=json', '--max-diagnostics=none'),
    read: readBiome,
    write: (project) => biome(project, '--write'),
  },
  'ruff-format': {
    title: 'Ruff format',
    command: (project) => ruff(project, '--check', '--output-format', 'json'),
    read: readRuff,
    write: (project) => ruff(project),
  },
};
