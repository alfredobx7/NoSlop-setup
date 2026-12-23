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

const withoutComments = (text) => text.replace(/^\s*#.*$/gm, '');

function sourcesIn(files, read) {
  const texts = (pattern) =>
    files.filter((file) => pattern.test(file)).map((file) => ({ file, text: withoutComments(read(file)) }));
  const nodePackages = files.filter((file) => PACKAGE_FILE.test(file)).map((file) => readPackage(file, read));
  return {
    read,
    files,
    nodePackages,
    pythonPackages: texts(PYTHON_PACKAGES),
    commands: [...nodePackages.map(({ file, commands }) => ({ file, text: commands })), ...texts(COMMAND_FILES)],
  };
}

const withoutValues = (text) => text.replace(/^(\s*[\w-]+\s*=\s*)(["']).*\2\s*$/gm, '$1');
const namesPackage = (text, name) =>
  new RegExp(`(^|["'\\s])${name}(?=$|["'\\s=<>~!;\\[,])`, 'm').test(withoutValues(text));
const hasSection = (text, name) => new RegExp(`^\\[(tool[.:])?${name}[\\].]`, 'm').test(text);

function placesOf(
  { files: ownFiles, packages = [], keys = [], sections = [], command, turnedOffBy },
  { files, nodePackages, pythonPackages, commands, read },
) {
  if (turnedOffBy && files.some((file) => turnedOffBy.files.test(file) && turnedOffBy.text.test(read(file)))) {
    return [];
  }
  return [
    ...new Set([
      ...(ownFiles ? files.filter((file) => ownFiles.test(file)) : []),
      ...nodePackages
        .filter((entry) => packages.some((name) => name in entry.packages) || keys.some((key) => key in entry.all))
        .map(({ file }) => file),
      ...pythonPackages
        .filter(
          ({ text }) =>
            packages.some((name) => namesPackage(text, name)) || sections.some((name) => hasSection(text, name)),
        )
        .map(({ file }) => file),
      ...(command ? commands.filter(({ text }) => command.test(text)).map(({ file }) => file) : []),
    ]),
  ];
}

const MOST_PLACES = 3;
const shorten = (places) =>
  `${places.slice(0, MOST_PLACES).join(', ')}${places.length > MOST_PLACES ? ` and ${places.length - MOST_PLACES} more` : ''}`;

export function describeEnvironment(files, read) {
  const sources = sourcesIn(files, read);
  const areas = AREAS.filter(({ code }) => files.some((file) => code.test(file))).map(
    ({ name, recommended, tools }) => ({
      name,
      recommended,
      found: tools
        .map((tool) => ({ name: tool.name, places: placesOf(tool, sources) }))
        .filter(({ places }) => places.length > 0),
    }),
  );
  const line = ({ name, found }) =>
    `  ${name}: ${found.map((tool) => `${tool.name} (${shorten(tool.places)})`).join(', ')}`;
  const here = areas.filter(({ found }) => found.length > 0);
  const missing = areas.filter(({ found }) => found.length === 0);
  return [
    'What the project already has. Show this to the user first:',
    ...(here.length > 0 ? here.map(line) : ['  nothing was found']),
    '',
    'Not found. Look for it yourself before you call it missing. We recommend:',
    ...(missing.length > 0
      ? missing.map(({ name, recommended }) => `  ${name}: ${recommended}`)
      : ['  nothing, every area is covered']),
  ];
}
