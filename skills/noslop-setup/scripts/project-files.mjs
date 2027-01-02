import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hookFiles } from './agent-hooks.mjs';
import { rulesFor } from './agent-rules.mjs';
import { privateToolsFile, settingsFile } from './check-settings.mjs';
import { isFileFor, packagesOf, usesRuff } from './chosen-tools.mjs';
import { githubChecks } from './github-checks.mjs';
import { checkPlaces, readToExtend, writeInside } from './stay-inside.mjs';
import { writeWhole } from '../templates/shared/checks/files.mjs';
import { addLines, addPackages, addRules } from './merge.mjs';

const TEMPLATES = fileURLToPath(new URL('../templates', import.meta.url));
const FOLDERS = { web: ['web'], typescript: ['web', 'typescript'], python: ['python'] };
const IGNORED = ['node_modules/', '.tools/', '.env', '.venv/', '__pycache__/'];

export const readTemplate = (...path) => readFileSync(join(TEMPLATES, ...path), 'utf8');

function filesIn(folder) {
  const root = join(TEMPLATES, folder);
  const paths = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath ?? entry.path, entry.name));
  return paths.map((path) => ({
    file: relative(root, path).replaceAll('\\', '/'),
    change: () => readFileSync(path, 'utf8'),
    isWhole: true,
  }));
}

export const newestVersions = () => JSON.parse(readTemplate('versions.json'));

const COMMENT_RULE = /^checks\/rules\/no-comments-/;

export function checkFiles(isThere, tools) {
  const ours = ['shared', 'web', 'typescript', 'python'].flatMap((folder) =>
    filesIn(folder).map(({ file, change }) => ({ file, change, isShared: folder === 'shared' })),
  );
  const hasCommentRules = ours.some(({ file }) => COMMENT_RULE.test(file) && isThere(file));
  const isWanted = (file) => isFileFor(tools, file) && (hasCommentRules || !COMMENT_RULE.test(file));
  return ours
    .filter(({ file, isShared }) => file.startsWith('checks/') && isWanted(file) && (isShared || isThere(file)))
    .map(({ file, change }) => ({ file, text: change() }));
}

const has = ({ project }, file) => existsSync(join(project, file));

const GITHUB_CHECKS = '.github/workflows/pull-request.yml';
const GITHUB_TEXT = '.github/workflows/pull-request-text.yml';

const PYTHON_LOCKS = ['uv.lock', 'poetry.lock'];
const NODE_LOCKS = ['package-lock.json', 'yarn.lock', 'bun.lock', 'bun.lockb'];

export const needsOwnRuff = (options) =>
  usesRuff(options.tools) && (options.isCopy || !PYTHON_LOCKS.some((file) => has(options, file)));

const hasOwnList = (options) => !options.isCopy && has(options, 'package.json');

export const hasPrivateTools = (options) =>
  (!hasOwnList(options) && packagesOf(options.tools).length > 0) || needsOwnRuff(options);

function targetOf(path) {
  const isLink = lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink();
  return isLink ? resolve(dirname(path), readlinkSync(path)) : path;
}

function isSameFile(project, ...names) {
  const [target, otherTarget] = names.map((name) => targetOf(join(project, name)));
  if (target === otherTarget) {
    return true;
  }
  const [one, two] = names.map((name) => statSync(join(project, name), { bigint: true, throwIfNoEntry: false }));
  return Boolean(one && two) && one.ino === two.ino && one.dev === two.dev;
}

const SAME_SETTINGS = {
  'ruff.toml': [['.ruff.toml'], ['pyproject.toml', /^\[tool\.ruff/m]],
  'biome.json': [['biome.jsonc'], ['.biome.json'], ['.biome.jsonc']],
  'pyrightconfig.json': [['pyproject.toml', /^\[tool\.pyright/m]],
};

function ownSettingsFor(options, file) {
  const isOwn = ([name, pattern]) =>
    has(options, name) && (!pattern || pattern.test(readFileSync(join(options.project, name), 'utf8')));
  return (SAME_SETTINGS[file] ?? []).find(isOwn)?.[0] ?? null;
}

export const settingsElsewhere = (options) =>
  Object.keys(SAME_SETTINGS)
    .filter((file) => isFileFor(options.tools, file))
    .map((file) => ({ file, own: ownSettingsFor(options, file) }))
    .filter(({ own }) => own !== null);

function hasRemovedCommentRules({ project }) {
  const folder = join(project, 'checks', 'rules');
  const settings = join(project, 'checks', 'settings.json');
  const hadAstGrep = existsSync(settings) && /"ast-grep"/.test(readFileSync(settings, 'utf8'));
  return (
    hadAstGrep && !(existsSync(folder) && readdirSync(folder).some((name) => COMMENT_RULE.test(`checks/rules/${name}`)))
  );
}

const bansComments = (options) => options.tools.includes('ast-grep') && !hasRemovedCommentRules(options);

export const rulesFile = (options) => ({
  file: 'AGENTS.md',
  change: (text) =>
    addRules(
      text,
      rulesFor(readTemplate('rules', 'AGENTS.md'), {
        bansComments: bansComments(options),
        hooks: options.ruleHooks ?? options.hooks,
      }),
    ),
});

export function planFiles(options) {
  const { npm: versions, python } = JSON.parse(readTemplate('versions.json'));
  const packages = Object.fromEntries(packagesOf(options.tools).map((name) => [name, versions[name]]));
  const own = {
    ...(hasOwnList(options) ? {} : { npm: packages }),
    ...(needsOwnRuff(options) ? { python } : {}),
  };
  const read = (file) => (has(options, file) ? readFileSync(join(options.project, file), 'utf8') : null);
  const folders = [...new Set(['shared', ...options.kinds.flatMap((kind) => FOLDERS[kind])])];
  return [
    ...folders
      .flatMap(filesIn)
      .filter(
        ({ file }) =>
          isFileFor(options.tools, file) &&
          (bansComments(options) || !COMMENT_RULE.test(file)) &&
          ownSettingsFor(options, file) === null,
      ),
    settingsFile(options),
    ...(own.npm
      ? []
      : [
          { file: 'package.json', change: (text) => addPackages(text, packages) },
          ...(NODE_LOCKS.some((file) => has(options, file)) || !options.tools.includes('ast-grep')
            ? []
            : [
                {
                  file: 'pnpm-workspace.yaml',
                  change: () => readTemplate('pnpm', 'pnpm-workspace.yaml'),
                  isWhole: true,
                },
              ]),
        ]),
    ...(hasPrivateTools(options) ? [privateToolsFile(options, own)] : []),
    ...(options.isCopy ? [] : [{ file: '.gitignore', change: (text) => addLines(text, IGNORED) }]),
    { file: '.gitattributes', change: (text) => addLines(text, ['/checks/** text eol=lf']) },
    rulesFile(options),
    ...(options.github
      ? [
          {
            file: GITHUB_CHECKS,
            change: () =>
              githubChecks(readTemplate('github', GITHUB_CHECKS), (file) => has(options, file), {
                hasPrivateTools: hasPrivateTools(options),
                findsSecrets: options.tools.includes('gitleaks'),
              }),
            isWhole: true,
          },
          { file: GITHUB_TEXT, change: () => readTemplate('github', GITHUB_TEXT), isWhole: true },
        ]
      : []),
    ...(options.choices === 'personal' ? [] : hookFiles(options, readTemplate, read)),
    ...(options.agents.includes('claude') && !isSameFile(options.project, 'CLAUDE.md', 'AGENTS.md')
      ? [{ file: 'CLAUDE.md', change: (text) => addLines(text, ['@AGENTS.md']) }]
      : []),
  ];
}

export function ignoreInCopy({ commonFolder }) {
  const path = join(commonFolder, 'info', 'exclude');
  writeWhole(path, addLines(existsSync(path) ? readFileSync(path, 'utf8') : '', IGNORED));
}

const sameText = (a, b) => a.replaceAll('\r\n', '\n') === b.replaceAll('\r\n', '\n');

function checkFolders(project, files) {
  for (const { file } of files) {
    const parts = file.split('/');
    const blocked = parts
      .map((_, index) => parts.slice(0, index + 1).join('/'))
      .find((path) => {
        const found = statSync(join(project, path), { throwIfNoEntry: false });
        return found && found.isDirectory() !== (path !== file);
      });
    if (blocked) {
      throw new Error(
        `${blocked} is ${blocked === file ? 'a folder, but a file' : 'a file, but a folder'} is needed there. Nothing was changed. Ask the user.`,
      );
    }
  }
}

export function writeFiles(project, files, onlyList = false) {
  checkFolders(project, files);
  const planned = files.map(({ file, change, isWhole }) => {
    const path = join(project, file);
    const whole = () => (existsSync(path) ? readFileSync(path, 'utf8') : null);
    const old = isWhole ? whole() : readToExtend(project, file);
    const text = change(old);
    return {
      file,
      text,
      isNew: old === null,
      isSame: old !== null && sameText(old, text),
      isKept: Boolean(isWhole) && old !== null && !sameText(old, text),
    };
  });
  const toWrite = planned.filter(({ isSame, isKept }) => !isSame && !isKept);
  if (onlyList) {
    checkPlaces(
      project,
      toWrite.map(({ file }) => file),
    );
  } else {
    writeInside(project, toWrite);
  }
  return {
    added: toWrite.filter(({ isNew }) => isNew).map(({ file }) => file),
    extended: toWrite.filter(({ isNew }) => !isNew).map(({ file }) => file),
    kept: planned.filter(({ isKept }) => isKept).map(({ file }) => file),
  };
}
