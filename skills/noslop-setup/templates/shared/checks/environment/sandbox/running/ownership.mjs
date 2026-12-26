import { readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, sep } from 'node:path';
import { programFolders, runIn } from '../../programs/run-programs.mjs';

const NETWORK_PATH = /^[\\/]{2}/;
const ORIGIN = ['config', '--local', '--get', 'remote.origin.url'];
const REPOSITORY = ['rev-parse', '--path-format=absolute', '--git-common-dir', '--show-superproject-working-tree'];
const WORKTREES = ['worktree', 'list', '--porcelain'];

function comparable(path) {
  const composed = path.normalize('NFC');
  return process.platform === 'win32' ? composed.toLowerCase() : composed;
}

function realFolder(folder) {
  try {
    return realpathSync.native(folder);
  } catch {
    return folder;
  }
}

function isFolder(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function namesIn(folder) {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
}

const onDisk = (place) => ({ place, path: place, isThere: true });

function nearestOnDisk(folder) {
  const parent = dirname(folder);
  if (isFolder(folder) || parent === folder) {
    return onDisk(realFolder(folder));
  }
  const above = nearestOnDisk(parent);
  const gone = { ...above, path: join(above.path, basename(folder)), isThere: false };
  if (!above.isThere) {
    return gone;
  }
  const wanted = comparable(basename(folder));
  const alike = namesIn(above.place).find((name) => comparable(name) === wanted && isFolder(join(above.place, name)));
  return alike ? onDisk(realFolder(join(above.place, alike))) : gone;
}

const isAtOrUnder = (folder, path) => `${comparable(path)}${sep}`.startsWith(`${comparable(folder)}${sep}`);

function goneWorktreesOf(repository) {
  return (repository.tryGit(...WORKTREES) ?? '')
    .split(/\r?\n/)
    .filter((line) => line.startsWith('worktree '))
    .map((line) => nearestOnDisk(line.slice('worktree '.length)))
    .filter(({ isThere }) => !isThere)
    .map(({ path }) => path);
}

const sameAddress = (address) =>
  address
    .trim()
    .replace(/\/+$/, '')
    .replace(/\.git$/, '');

export function ownershipOf(project) {
  const places = programFolders(project);
  const [ownRepository] = (project.repository.tryGit(...REPOSITORY) ?? '').split(/\r?\n/);
  const origin = sameAddress(project.repository.tryGit(...ORIGIN) ?? '');
  const goneWorktrees = goneWorktreesOf(project.repository);
  const asked = new Map();

  async function askGit(folder, args) {
    const answer = await runIn(places, 'git', ['-C', folder, ...args], { shell: false }).catch(() => null);
    return answer?.exitCode === 0 ? answer.stdout.trim() : '';
  }

  async function isOurs({ place, path, isThere }) {
    if (!isAbsolute(ownRepository)) {
      return false;
    }
    if (!isThere && goneWorktrees.some((worktree) => isAtOrUnder(worktree, path))) {
      return true;
    }
    const [repository, superproject] = (await askGit(place, REPOSITORY)).split(/\r?\n/);
    if (!isAbsolute(repository)) {
      return false;
    }
    if (comparable(realFolder(repository)) === comparable(realFolder(ownRepository))) {
      return true;
    }
    const canBeClone = origin && !superproject && (isThere || project.isAround(place));
    return Boolean(canBeClone) && sameAddress(await askGit(place, ORIGIN)) === origin;
  }

  return async function isOfProject(folder) {
    if (!isAbsolute(folder) || NETWORK_PATH.test(folder)) {
      return false;
    }
    if (!asked.has(folder)) {
      asked.set(folder, isOurs(nearestOnDisk(folder)));
    }
    return asked.get(folder);
  };
}
