import { writeFileSync } from 'node:fs';
import { Repository } from '../../templates/shared/checks/git.mjs';
import { readReceipt } from '../../templates/shared/checks/receipt.mjs';
import { activeBase } from '../../templates/shared/checks/agents/activation.mjs';
import { verifyDraft } from './draft.mjs';

const BRANCH = 'refs/heads/setup/noslop';

export function approvedCommit(repository, setup) {
  verifyDraft(repository, setup);
  const commit = repository.commitOf('HEAD');
  const records = setup.records;
  if (
    !commit ||
    records.green?.commit !== commit ||
    !repository.isClean() ||
    repository.git('rev-list', '--parents', '-1', commit) !== `${commit} ${setup.draft.base}` ||
    readReceipt(repository, repository.treeOf(commit))?.commit !== commit
  ) {
    throw new Error('Check the exact clean setup commit on top of the original main first.');
  }
  return commit;
}

function sourceOf({ draft }) {
  const source = new Repository(draft.source);
  if (source.commitOf('refs/heads/main') !== draft.base || !source.isClean()) {
    throw new Error('The original project changed. Start a fresh draft.');
  }
  return source;
}

export function place(repository, setup, keep) {
  if (!['private', 'local-main', 'share'].includes(keep)) throw new Error('Choose private, local-main or share.');
  const commit = approvedCommit(repository, setup);
  const source = sourceOf(setup);
  if (keep !== 'private') {
    if (
      source.tryGit('show-ref', '--verify', '--quiet', BRANCH) !== null ||
      source.tryGit('symbolic-ref', '-q', BRANCH)
    )
      throw new Error('The setup branch already exists. No branch was replaced.');
    source.git(
      'fetch',
      '--no-tags',
      '--no-recurse-submodules',
      '--no-write-fetch-head',
      '--no-prune',
      '--refmap=',
      '--',
      repository.folder,
      commit,
    );
    source.git('update-ref', '--no-deref', BRANCH, commit, '0'.repeat(40));
    console.log('Prepared setup/noslop in the original project. Nothing was pushed.');
    if (keep === 'local-main') console.log('Only the user merges. Fast-forward local main before the final report.');
  }
  return { keep, commit };
}

export function activate(repository, setup) {
  const { keep, commit } = setup.records.placement;
  if (approvedCommit(repository, setup) !== commit) throw new Error('The verified setup changed.');
  const source = new Repository(setup.draft.source);
  const wanted = keep === 'local-main' ? commit : setup.draft.base;
  if (source.commitOf('refs/heads/main') !== wanted || (keep !== 'private' && source.commitOf(BRANCH) !== commit))
    throw new Error('Waiting for the approved local branch. Only the user merges.');
  writeFileSync(`${setup.draft.folder}.active.json`, JSON.stringify({ commit, approved: setup }), {
    mode: 0o600,
    flag: 'wx',
  });
}

export function activationProblem(repository) {
  try {
    return activeBase(repository) ? null : 'Missing private activation.';
  } catch (error) {
    return error.message;
  }
}
