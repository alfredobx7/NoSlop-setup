import { AREAS } from './known-tools.mjs';

const PACKAGE_FILE = /(^|\/)package\.json$/;
const PYTHON_PACKAGES =
  /(^|\/)(pyproject\.toml|requirements[^/]*\.txt|requirements\/[^/]+\.txt|Pipfile|setup\.cfg|tox\.ini)$/;
const COMMAND_FILES =
  /^(\.github\/workflows\/[^/]+\.ya?ml|\.gitlab-ci\.ya?ml|\.pre-commit-config\.ya?ml|\.?lefthook\.ya?ml|Makefile|justfile|tox\.ini|noxfile\.py|\.husky\/[^_/]+|\.githooks\/[^/]+)$/;

const asObject = (value) => (value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {});

function readPackage(file, read) {
  try {
    const all = asObject(JSON.parse(read(file).replace(/^\uFEFF/, '')));
    return {
      file,
      all,
      packages: { ...asObject(all.dependencies), ...asObject(all.devDependencies) },
      commands: Object.values(asObject(all.scripts)).join('\n'),
    };
  } catch {
    return { file, all: {}, packages: {}, commands: '' };
  }
}

export const withoutComments = (text) => text.replace(/^[^\S\n]*#.*$/gm, '');

function sourcesIn(files, read, moreCommands) {
  const texts = (pattern) =>
    files.filter((file) => pattern.test(file)).map((file) => ({ file, text: withoutComments(read(file)) }));
  const nodePackages = files.filter((file) => PACKAGE_FILE.test(file)).map((file) => readPackage(file, read));
  return {
    read,
    files,
    nodePackages,
    pythonPackages: texts(PYTHON_PACKAGES),
    commands: [
      ...nodePackages.map(({ file, commands }) => ({ file, text: commands })),
      ...texts(COMMAND_FILES),
      ...moreCommands,
    ],
  };
}

const withoutValues = (text) => text.replace(/^([^\S\n]*[\w-]+[^\S\n]*=[^\S\n]*)(["']).*\2[^\S\n]*$/gm, '$1');
const namesPackage = (text, name) =>
  new RegExp(`(^|["'\\s])${name}(?=$|["'\\s=<>~!;\\[,])`, 'm').test(withoutValues(text));
const hasSection = (text, name) => new RegExp(`^\\[(tool[.:])?${name}[\\].]`, 'm').test(text);

function placesOf(
  { files: ownFiles, packages = [], keys = [], sections = [], command, turnedOffBy },
  { files, nodePackages, pythonPackages, commands, read },
) {
  if (turnedOffBy && files.some((file) => turnedOffBy.files.test(file) && turnedOffBy.text.test(read(file)))) {
    return { settings: [], lists: [], commands: [] };
  }
  const filesOf = (entries) => entries.map(({ file }) => file);
  return {
    settings: ownFiles ? files.filter((file) => ownFiles.test(file)) : [],
    lists: [
      ...filesOf(
        nodePackages.filter(
          (entry) => packages.some((name) => name in entry.packages) || keys.some((key) => key in entry.all),
        ),
      ),
      ...filesOf(
        pythonPackages.filter(
          ({ text }) =>
            packages.some((name) => namesPackage(text, name)) || sections.some((name) => hasSection(text, name)),
        ),
      ),
    ],
    commands: command ? filesOf(commands.filter(({ text }) => command.test(text))) : [],
  };
}

export function findTools(files, read, moreCommands = []) {
  const sources = sourcesIn(files, read, moreCommands);
  return AREAS.filter(({ code }) => files.some((file) => code.test(file))).map(({ name, recommended, tools }) => ({
    name,
    recommended,
    found: tools
      .map((tool) => {
        const { settings, lists, commands } = placesOf(tool, sources);
        return {
          tool,
          name: tool.name,
          settings,
          commands,
          places: [...new Set([...settings, ...lists, ...commands])],
        };
      })
      .filter(({ places }) => places.length > 0),
  }));
}
