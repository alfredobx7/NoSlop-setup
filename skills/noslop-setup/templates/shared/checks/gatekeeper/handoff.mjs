import { saveReview } from '../hooks/reviews.mjs';
import { hasReceipt } from '../receipt.mjs';
import { fetchBase, fetchFromSandbox } from './fetch.mjs';
import { saveHandoff } from './handoff-record.mjs';
import { warningFor } from './protected-files.mjs';
import { checkLocalBranch, makeBranch } from './publish-branch.mjs';
import { NotJudged } from './stop.mjs';

export async function confirmApproval(facts) {
  const { approval, commit, mainCommit, repository, lock, signal } = facts;
  if (approval?.result !== 'approved' || approval.commit !== commit || !hasReceipt(repository, commit)) {
    throw new NotJudged('This exact commit needs passing checks and an independent approval.');
  }
  const candidate = await fetchFromSandbox(facts, lock, 'confirmed');
  if (candidate !== commit || fetchBase(facts).mainCommit !== mainCommit) {
    throw new NotJudged('The candidate or base changed during review. Run the checks and review again.');
  }
  signal.throwIfAborted();
}

export function keepLocal(facts) {
  const { repository, task, approval, commit, lock, protectedFiles } = facts;
  checkLocalBranch(facts);
  makeBranch(facts);
  saveReview(repository, repository.treeOf(commit), approval.output);
  saveHandoff(repository, task, { commit, minor: approval.minor ?? [], protectedFiles });
  const message = `The local branch "${lock.branch}" points to the approved commit ${commit}. Nothing was pushed.${warningFor(protectedFiles)}`;
  return { approval: { ...approval, message } };
}
