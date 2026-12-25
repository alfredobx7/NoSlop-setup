import { lstatSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';
import { run } from '../../process.mjs';

export const MOST_SECONDS = 20;
const IS_WINDOWS = process.platform === 'win32';
const VERSION = /\d+(?:\.\d+)+[-+.\w]*/;
const PROJECT_PROGRAMS = /[\\/]node_modules[\\/]\.bin[\\/]?$/;

const COMMANDS = {
  git: ['git', '--version'],
  node: ['node', '--version'],
  pnpm: ['pnpm', '--version'],
  npm: ['npm', '--version'],
  yarn: ['yarn', '--version'],
  bun: ['bun', '--version'],
  gitleaks: ['gitleaks', 'version'],
  python: ['python', '--version'],
  python3: ['python3', '--version'],
  uv: ['uv', '--version'],
  ruff: ['ruff', '--version'],
  gh: ['gh', '--version'],
  claude: ['claude', '--version'],
  codex: ['codex', '--version'],
  docker: ['docker', '--version'],
  dockerEngine: ['docker', 'version', '--format', '{{.Server.Os}}/{{.Server.Version}}'],
  podman: ['podman', '--version'],
  podmanEngine: ['podman', 'info', '--format', '{{.Host.OS}}/{{.Version.Version}}'],
};

export function programFolders(project) {
  const all = (process.env.PATH ?? '')
    .split(delimiter)
    .filter((folder) => isAbsolute(folder) && !PROJECT_PROGRAMS.test(folder));
  return {
    folders: all.filter((folder) => !project.isAround(folder)),
    skipped: all.filter((folder) => project.isAround(folder)),
  };
}

const endings = () => (IS_WINDOWS ? (process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';') : ['']);

export function isFile(path) {
  try {
    return !lstatSync(path).isDirectory();
  } catch {
    return false;
  }
}

export const isInstalled = (name, folders) =>
  folders.some((folder) => endings().some((ending) => isFile(join(folder, `${name}${ending}`))));

export const runIn = ({ folders }, command, args, { shell = IS_WINDOWS } = {}) =>
  run(command, args, {
    folder: homedir(),
    shell,
    mostSeconds: MOST_SECONDS,
    variables: {
      PATH: folders.join(delimiter),
      NoDefaultCurrentDirectoryInExePath: '1',
      COREPACK_ENABLE_NETWORK: '0',
    },
  });

function versionIn({ exitCode, isTooSlow, stdout, stderr }) {
  const answer = `${stdout}\n${stderr}`.trim();
  if (isTooSlow) {
    return { isTooSlow, problem: `It did not answer in ${MOST_SECONDS} seconds` };
  }
  const version = exitCode === 0 ? VERSION.exec(answer)?.[0] : null;
  return version
    ? { version, answer }
    : { problem: `It gave no version: ${answer.split(/\r?\n/)[0] || `exit code ${exitCode}`}` };
}

async function askProgram(name, { folders, skipped }) {
  const [command, ...args] = COMMANDS[name];
  const asked = COMMANDS[name].join(' ');
  if (!isInstalled(command, folders)) {
    return isInstalled(command, skipped)
      ? { name, asked, problem: 'It is in the folder of the project, so this page does not start it' }
      : { name, asked, isMissing: true };
  }
  const result = await runIn({ folders }, command, args);
  return { name, asked, ...versionIn(result) };
}

export async function runPrograms(project, names) {
  const places = programFolders(project);
  const answers = await Promise.all(names.map((name) => askProgram(name, places)));
  return Object.fromEntries(answers.map((answer) => [answer.name, answer]));
}

export const PROGRAM_NAMES = Object.keys(COMMANDS);
