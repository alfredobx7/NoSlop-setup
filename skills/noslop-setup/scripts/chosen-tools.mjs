const ALL_KINDS = ['web', 'typescript', 'python'];

const BIOME_FILES = /^(biome\.json$|checks\/biome\/)/;
const TOOLS = {
  biome: { kinds: ['web', 'typescript'], package: '@biomejs/biome', files: BIOME_FILES },
  typescript: { kinds: ['typescript'], package: 'typescript', files: /^tsconfig\.json$/ },
  ruff: { kinds: ['python'], files: /^ruff\.toml$/ },
  pyright: { kinds: ['python'], package: 'pyright', files: /^pyrightconfig\.json$/ },
  'ast-grep': { kinds: ALL_KINDS, package: '@ast-grep/cli', files: /^(sgconfig\.yml$|checks\/rules\/no-comments-)/ },
  'biome-format': { kinds: ['web', 'typescript'], package: '@biomejs/biome', files: BIOME_FILES },
  'ruff-format': { kinds: ['python'], files: /^ruff\.toml$/ },
  gitleaks: { kinds: ALL_KINDS, files: /^gitleaks\.toml$/ },
};
const NO_TOOLS = 'none';

export const toolsFor = (kinds) =>
  Object.keys(TOOLS).filter((name) => TOOLS[name].kinds.some((kind) => kinds.includes(kind)));

export function chooseTools(kinds, text) {
  const possible = toolsFor(kinds);
  if (text === undefined) {
    return possible;
  }
  const chosen = text === NO_TOOLS ? [] : text.split(',').map((name) => name.trim());
  const wrong = chosen.filter((name) => !possible.includes(name));
  if (wrong.length > 0) {
    throw new Error(
      `--tools cannot be used with: ${wrong.join(', ') || '(empty)'}. For ${kinds.join(',')}, choose from ${possible.join(', ')}, or write "${NO_TOOLS}".`,
    );
  }
  return possible.filter((name) => chosen.includes(name));
}

export const packagesOf = (tools) => [...new Set(tools.map((name) => TOOLS[name].package).filter(Boolean))];

export const usesRuff = (tools) => tools.some((name) => ['ruff', 'ruff-format'].includes(name));

export function isFileFor(tools, file) {
  const owners = Object.keys(TOOLS).filter((name) => TOOLS[name].files.test(file));
  return owners.length === 0 || owners.some((name) => tools.includes(name));
}
