import { readGit } from '../../templates/shared/checks/gatekeeper/git-data.mjs';

const MAIN = 'refs/heads/main';
const LEAVE_NO_TRACE = ['--quiet', '--no-tags', '--no-recurse-submodules', '--no-write-fetch-head', '--refmap='];

const isPartOf = (source, earlier, later) => source.tryGit('merge-base', '--is-ancestor', earlier, later) !== null;

function mainOnOrigin(source) {
  const problem =
    'Nothing was started: git got no answer from origin, so the newest code is not known. Check the connection and the sign-in, and run it again.';
  const [commit] = readGit(source, ['ls-remote', '--', 'origin', MAIN], problem).toString().split('\t');
  if (commit) readGit(source, ['fetch', ...LEAVE_NO_TRACE, '--', 'origin', MAIN], problem);
  return commit || null;
}

export function newestMain(source, base) {
  const hasOrigin = source.git('remote').split('\n').includes('origin');
  const newest = (hasOrigin && mainOnOrigin(source)) || source.commitOf(MAIN);
  if (newest && isPartOf(source, newest, base)) return base;
  if (!newest || !isPartOf(source, base, newest)) {
    throw new Error(
      `Nothing was started: main in ${source.folder} has another history than the code that this copy was made from. Ask the user, and make a new copy with flow.mjs draft --from.`,
    );
  }
  return newest;
}
