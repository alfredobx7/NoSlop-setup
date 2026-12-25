import { realpathSync, statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { programFolders, runIn } from '../../programs/run-programs.mjs';

const WORKTREE = /^worktree (.+)$/gm;
const NETWORK_PATH = /^[\\/]{2}/;
const ORIGIN = ['config', '--local', '--get', 'remote.origin.url'];

function comparable(folder) {
  const slashed = folder.replaceAll('\\', '/').replace(/(?<=.)\/+$/, '');
  return process.platform === 'win32' ? slashed.toLowerCase() : slashed;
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

const sameAddress = (address) =>
  address
    .trim()
    .replace(/\/+$/, '')
    .replace(/\.git$/, '');

export function ownershipOf(project) {
  const places = programFolders(project);
  const listed = project.repository.tryGit('worktree', 'list', '--porcelain') ?? '';
  const roots = [project.folder, ...[...listed.matchAll(WORKTREE)].map(([, folder]) => folder.trim())].map((root) =>
    comparable(realFolder(root)),
  );
  const origin = sameAddress(project.repository.tryGit(...ORIGIN) ?? '');
  const asked = new Map();

  async function isClone(folder) {
    const { exitCode, stdout } = await runIn(places, 'git', ['-C', folder, ...ORIGIN], { shell: false });
    return exitCode === 0 && sameAddress(stdout) === origin;
  }

  return async function isOfProject(folder) {
    if (!isAbsolute(folder) || NETWORK_PATH.test(folder)) {
      return false;
    }
    const real = realFolder(folder);
    const place = comparable(real);
    if (roots.some((root) => place === root || place.startsWith(`${root}/`))) {
      return true;
    }
    if (!origin || !isFolder(real)) {
      return false;
    }
    if (!asked.has(place)) {
      asked.set(place, isClone(real));
    }
    return asked.get(place);
  };
}
