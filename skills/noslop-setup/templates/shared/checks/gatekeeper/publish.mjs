import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { saveReview } from '../hooks/reviews.mjs';
import { run } from '../process.mjs';
import { outputOf } from '../results.mjs';
import { readGit } from './git-data.mjs';
import { isOnOrigin, makeBranch, removeBranch } from './publish-branch.mjs';
import { warningFor } from './protected-files.mjs';
import { NotJudged, warn } from './stop.mjs';
import { withPlainWorktree } from './worktree.mjs';

const MOST_SECONDS = 900;
const OPEN_PULL_REQUEST = join('checks', 'pr.mjs');

function openPullRequest(
  { repository, commit, lock, baseBranch, approval, protectedFiles, signal },
  { folder, variables },
) {
  const problem = 'The commit is approved but not published: git could not prepare its branch. Look at the output.';
  readGit(repository, ['-C', folder, 'symbolic-ref', 'HEAD', `refs/heads/${lock.branch}`], problem);
  const text = join(variables.TMPDIR, 'pull-request.md');
  writeFileSync(text, repository.git('log', '-1', '--no-show-signature', '--format=%s%n%n%b', commit));
  const minor = (approval.minor.length > 0 ? approval.minor : ['']).map((finding) => `--remaining=${finding}`);
  const named = (protectedFiles.length > 0 ? protectedFiles : ['']).map((path) => `--protected=${path}`);
  return run(process.execPath, [OPEN_PULL_REQUEST, '--base', baseBranch, '--text', text, ...minor, ...named], {
    folder,
    variables: { ...variables, PYTHONPATH: process.env.PYTHONPATH },
    mostSeconds: MOST_SECONDS,
    signal,
  });
}

async function pushBranch(facts) {
  const isNew = makeBranch(facts);
  let isPushed = false;
  try {
    const result = await withPlainWorktree(facts, (place) => openPullRequest(facts, place));
    isPushed = isOnOrigin(facts);
    return { result, isPushed };
  } finally {
    if (isNew && !isPushed) {
      try {
        removeBranch(facts);
      } catch ({ message }) {
        warn(message);
      }
    }
  }
}

function whyItEnded({ startError, isTooSlow, exitCode }) {
  return startError?.message ?? (isTooSlow ? `it took more than ${MOST_SECONDS} seconds` : `exit code ${exitCode}`);
}

export async function publish(facts) {
  const { repository, task, commit, lock, approval, protectedFiles } = facts;
  saveReview(repository, repository.treeOf(commit), approval.output);
  const { result, isPushed } = await pushBranch(facts);
  if (result.exitCode !== 0 || !isPushed) {
    const where = isPushed
      ? `The branch "${lock.branch}" is on origin, but its pull request is not ready`
      : 'Nothing was pushed';
    const notReady = new NotJudged(
      `The commit ${commit} is approved but not published (${whyItEnded(result)}). ${where}. Correct what the output says, and run the command again.`,
      outputOf(result),
    );
    throw Object.assign(notReady, { isPublished: isPushed });
  }
  const message = `The task "${task}" is approved, and exactly the commit ${commit} is published on the branch "${lock.branch}". Only a person merges it, after reading the report and the pull request.${warningFor(protectedFiles)}`;
  return { approval: { ...approval, message, output: `${approval.output}\n${result.stdout}`, isPublished: true } };
}
