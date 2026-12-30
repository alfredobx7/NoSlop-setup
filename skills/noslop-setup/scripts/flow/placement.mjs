import { writeFileSync } from 'node:fs';
import { Repository } from '../../templates/shared/checks/git.mjs';
import { readReceipt } from '../../templates/shared/checks/receipt.mjs';
import { activeBase } from '../../templates/shared/checks/agents/activation.mjs';
import { CONNECTIONS, namesThisComputer } from '../../templates/shared/checks/hooks/personal-files.mjs';
import { verifyDraft } from './draft.mjs';
import { nameFiles, unsavedFiles } from '../../templates/shared/checks/unsaved-files.mjs';

const BRANCH = 'refs/heads/setup/noslop';

export function approvedCommit(repository, setup) {
  verifyDraft(repository, setup);
  const commit = repository.commitOf('HEAD');
  const records = setup.records;
  if (commit && repository.git('rev-list', '--parents', '-1', commit) !== `${commit} ${setup.draft.base}`) {
    throw new Error(
      'The setup has to be exactly one commit on top of the original main. Run git reset --soft main, commit again, and go on from the step green.',
    );
  }
  if (
    !commit ||
    records.green?.commit !== commit ||
    !repository.isClean() ||
    readReceipt(repository, repository.treeOf(commit))?.commit !== commit
  ) {
    throw new Error('Check the exact clean setup commit on top of the original main first.');
  }
  return commit;
}

function sourceOf({ draft }, keep) {
  const source = new Repository(draft.source);
  if (source.commitOf('refs/heads/main') !== draft.base) {
    throw new Error('The original project has a new commit on main. Start a fresh draft.');
  }
  const unsaved = keep === 'private' ? [] : unsavedFiles(source);
  if (unsaved.length > 0) {
    throw new Error(
      `The original project has files that are not committed: ${nameFiles(unsaved)}, in ${draft.source}. Ask the user to commit or move them, and try again.`,
    );
  }
  return source;
}

function checkNoFolderIsShared(repository, commit) {
  const files = CONNECTIONS.filter((file) => namesThisComputer(repository.read(commit, file)));
  if (files.length > 0) {
    throw new Error(
      `Nothing was shared: ${files.join(' and ')} names a folder on this computer, because the skill is not in the commit. Keep the setup private, or ask the user to commit the skill in the original project and make a new copy with flow.mjs draft --from.`,
    );
  }
}

export function place(repository, setup, keep) {
  if (!['private', 'local-main', 'share'].includes(keep)) throw new Error('Choose private, local-main or share.');
  const commit = approvedCommit(repository, setup);
  const source = sourceOf(setup, keep);
  if (keep !== 'private') {
    checkNoFolderIsShared(repository, commit);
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
