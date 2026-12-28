import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createProject } from './temporary-project.mjs';

const IS_WINDOWS = process.platform === 'win32';
const SUFFIX = IS_WINDOWS ? '.exe' : '';
const ROOT = process.env.LINT_SCENE;
const installed = { filename: 'installed.py', location: { row: 1 }, code: 'X2' };
const INSTALLED_FINDING = [{ ...installed, message: 'Found by the installed Ruff' }];
const VENV_PROGRAMS = join('.venv', IS_WINDOWS ? 'Scripts' : 'bin');

export const RUFF_IN_VENV = join(VENV_PROGRAMS, `ruff${SUFFIX}`);
export const RUFF_IN_TOOLS = join('.tools', 'ruff', 'bin', `ruff${SUFFIX}`);

const linesOf = (path) => (fs.existsSync(path) ? fs.readFileSync(path, 'utf8').split('\n') : []);
const note = (file, entry) => fs.appendFileSync(join(ROOT, file), `${JSON.stringify(entry)}\n`);
const filesUnder = (folder) =>
  fs
    .readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)).replaceAll('\\', '/'));

const badLines = (folder, ending) =>
  filesUnder(folder)
    .filter((file) => file.endsWith(ending) && !/^(node_modules|checks)\//.test(file))
    .flatMap((file) =>
      linesOf(join(folder, file)).flatMap((text, index) => (text.includes('BAD') ? [{ file, line: index + 1 }] : [])),
    );

const message = 'Found by the image';
const asRuff = ({ file, line }) => ({ filename: `/project/${file}`, location: { row: line }, code: 'X1', message });
const inBiome = { category: 'lint/x', severity: 'error', message };
const asBiome = ({ file, line }) => ({ ...inBiome, location: { path: file, start: { line } } });
const IMAGE_PROGRAMS = {
  ruff: (folder, isFormat) => (isFormat ? [] : badLines(folder, '.py').map(asRuff)),
  biome: (folder, isFormat) => ({
    summary: { changed: 0, unchanged: 1 },
    diagnostics: isFormat ? [] : badLines(folder, '.mjs').map(asBiome),
  }),
};

function runInImage(folder, program, args) {
  const words = program === 'sh' ? args.at(-1).split(/[\s"';&|()]+/) : [program, ...args];
  const nameOf = (word) => basename(word).replace(/\.(exe|m?js)$/, '');
  const word = words.find((each) => /^(ruff|biome|ast-grep|tsc|pyright|gitleaks)$/.test(nameOf(each)));
  if (!word) return 0;
  const name = nameOf(word);
  const inTheCode = word.includes('/')
    ? [word.replace(/^\/project\//, '')]
    : [`.venv/bin/${name}`, `node_modules/.bin/${name}`];
  if (inTheCode.some((path) => fs.existsSync(join(folder, path)))) note('from-the-code.jsonl', word);
  if (!fs.existsSync(join(ROOT, 'image', name))) {
    fs.writeSync(2, `OCI runtime exec failed: exec: "${name}": executable file not found in $PATH\n`);
    return 127;
  }
  note('image-runs.jsonl', name);
  fs.writeSync(1, JSON.stringify(IMAGE_PROGRAMS[name](folder, words.includes('format'))));
  return 0;
}

const input = async () => Buffer.concat(await Array.fromAsync(process.stdin));
const CONTAINER_COMMANDS = {
  info: () => (fs.existsSync(join(ROOT, 'docker-is-off')) ? 1 : fs.writeSync(1, 'linux\n') && 0),
  image: ([, name]) => (fs.existsSync(join(ROOT, 'built', name.replace(':', '-'))) ? 0 : 1),
  build: (args) => {
    const context = args.at(-1);
    fs.writeFileSync(join(ROOT, 'built', args[args.indexOf('--tag') + 1].replace(':', '-')), '');
    const read = (file) => [file, fs.readFileSync(join(context, file), 'utf8')];
    note('builds.jsonl', Object.fromEntries(filesUnder(context).map(read)));
    return 0;
  },
  run: async () => {
    note('containers.jsonl', 'started');
    fs.writeSync(1, 'ready\n');
    await input();
    return 0;
  },
  exec: async (args) => {
    const [container, program, ...rest] = args.filter((word) => word !== '--interactive');
    const folder = join(ROOT, 'containers', container);
    fs.mkdirSync(folder, { recursive: true });
    if (program === 'tar') return spawnSync('tar', ['-xf', '-'], { cwd: folder, input: await input() }).status;
    return program === 'xargs' ? 0 : runInImage(folder, program, rest);
  },
};

const startedAs = basename(process.argv0).replace(/\.exe$/, '');
if (ROOT && ['docker', 'podman'].includes(startedAs)) {
  const [command, ...args] = process.argv.slice(1);
  process.exit(await CONTAINER_COMMANDS[basename(command)](args));
}
if (ROOT && ['ruff', 'gitleaks'].includes(startedAs)) {
  note('computer.jsonl', process.argv0);
  fs.writeSync(1, JSON.stringify(startedAs === 'ruff' && fs.existsSync('installed.py') ? INSTALLED_FINDING : []));
  process.exit(0);
}

export function putProgram(scene, path) {
  fs.mkdirSync(dirname(path), { recursive: true });
  if (IS_WINDOWS) return fs.copyFileSync(process.execPath, path);
  const output = JSON.stringify(basename(path) === 'ruff' ? INSTALLED_FINDING : []);
  fs.writeFileSync(
    path,
    `#!/bin/sh\necho '"${path}"' >> '${join(scene, 'computer.jsonl')}'\n[ -f installed.py ] && echo '${output}' || echo '[]'\n`,
  );
  fs.chmodSync(path, 0o755);
}

export function sceneFor(
  t,
  { tools = ['ruff'], sandbox = { program: 'docker', image: 'node:22-slim' }, files = {} } = {},
) {
  const scene = fs.mkdtempSync(join(tmpdir(), 'noslop-lint-'));
  t.after(() => fs.rmSync(scene, { recursive: true, force: true }));
  for (const folder of ['programs', 'image', 'built']) fs.mkdirSync(join(scene, folder));
  for (const name of Object.keys(IMAGE_PROGRAMS)) fs.writeFileSync(join(scene, 'image', name), '');
  const put = IS_WINDOWS ? fs.copyFileSync : fs.symlinkSync;
  for (const name of ['docker', 'podman']) put(process.execPath, join(scene, 'programs', name + SUFFIX));
  const settings = {
    hooks: ['check-commit'],
    base: 'main',
    tools,
    tests: { all: 'node --version', file: ['node', '--test'] },
    codeFiles: '\\.none$',
    openLog: false,
    ...(sandbox && { sandbox }),
  };
  const own = { 'checks/settings.json': JSON.stringify(settings), '.gitignore': '.venv/\n.tools/\nnode_modules/\n' };
  const project = createProject(t, { ...own, ...files });
  project.commit('Base');
  project.git('switch', '--quiet', '--create', 'topic');
  const pathName = Object.keys(process.env).find((name) => name.toUpperCase() === 'PATH');
  const env = {
    LINT_SCENE: scene,
    NODE_OPTIONS: `--import=${pathToFileURL(import.meta.filename).href}`,
    [pathName]: `${join(scene, 'programs')}${delimiter}${process.env[pathName]}`,
  };
  const noted = (file) => JSON.parse(`[${linesOf(join(scene, file)).filter(Boolean)}]`);
  const STARTS = { commit: ['hooks/git-hook.mjs', 'pre-commit'], fast: ['check.mjs', '--fast'], push: ['check.mjs'] };
  const check = (mode = 'fast', variables = {}) => {
    if (mode !== 'fast') project.git('add', '--all');
    if (mode === 'push') project.commit('Change');
    const [script, ...args] = STARTS[mode];
    return project.runCheck(script, { ...env, ...variables }, ...args);
  };
  return { ...project, scene, env, pathName, noted, check, at: (...parts) => join(scene, ...parts) };
}
