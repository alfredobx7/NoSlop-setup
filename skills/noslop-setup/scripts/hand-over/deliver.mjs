import { readGit } from '../../templates/shared/checks/gatekeeper/git-data.mjs';
import { markHandedOver } from '../project-side/handed-over.mjs';

const NO_COMMIT = '0'.repeat(40);
const MOST_MILLISECONDS = 15 * 60 * 1000;
const LEAVE_NO_TRACE = ['--quiet', '--no-tags', '--no-recurse-submodules', '--no-write-fetch-head', '--refmap='];

const branchRef = (name) => `refs/heads/${name}`;

function demandSameOrNone(found, code, name, place) {
  if (found !== null && found !== code) {
    throw new Error(
      `Nothing was handed over: ${place} already has a branch "${name}" with other work, and it is never overwritten. The code is approved and saved. The user looks at the branch, and renames or removes it. Then call build with the same name to go on.`,
    );
  }
}

export function withCodeIn(source, copy, { code, name }, work) {
  const ref = `refs/noslop/approved/${name}`;
  const problem = 'Nothing was handed over: git could not bring the approved code to the project.';
  copy.git('update-ref', ref, code);
  readGit(source, ['fetch', ...LEAVE_NO_TRACE, '--', copy.folder, `+${ref}:${ref}`], problem);
  try {
    if (source.commitOf(ref) !== code) throw new Error(problem);
    return work();
  } finally {
    source.tryGit('update-ref', '-d', ref);
  }
}

export function makeLocalBranch(source, { code, name }) {
  const found = source.commitOf(branchRef(name));
  demandSameOrNone(found, code, name, 'the project');
  markHandedOver(source, code, branchRef(name));
  if (found === null) source.git('update-ref', branchRef(name), code, NO_COMMIT);
}

function commitOnGitHub(source, name) {
  const problem = 'Nothing was handed over: git got no answer from origin. Check the connection and the sign-in.';
  return (
    readGit(source, ['ls-remote', '--', 'origin', branchRef(name)], problem)
      .toString()
      .split('\t')[0] || null
  );
}

export function pushBranch(source, { code, name }) {
  const found = commitOnGitHub(source, name);
  demandSameOrNone(found, code, name, 'GitHub');
  if (found === null) {
    markHandedOver(source, code, branchRef(name));
    source.gitBytes(MOST_MILLISECONDS, 'push', '--no-follow-tags', 'origin', `${code}:${branchRef(name)}`);
  }
}
