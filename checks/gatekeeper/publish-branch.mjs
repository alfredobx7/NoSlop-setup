import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, posix, resolve } from 'node:path';
import { OUR_PRE_PUSH } from '../hooks/only-our-hooks.mjs';
import { isProtected } from '../hooks/protected-branches.mjs';
import { SETTINGS_FILE } from '../settings.mjs';
import { readGit } from './git-data.mjs';
import { PERSONAL_FILE } from '../personal-settings.mjs';
import { NotJudged } from './stop.mjs';

const NO_COMMIT = '0'.repeat(40);

const refOf = ({ lock }) => `refs/heads/${lock.branch}`;

export function demandReviewerToPublish({ reviewer }) {
  if (!reviewer) {
    throw new NotJudged(
      `Nothing was fetched from the sandbox: --publish needs a "reviewer" in "gatekeeper" in ${SETTINGS_FILE} on the main branch of origin, or in ${PERSONAL_FILE} in the git folder. A person adds it, or you leave out --publish.`,
    );
  }
}

function demandBranchOfItsOwn({ repository, baseBranch, lock: { branch } }) {
  const small = branch.toLowerCase();
  if (small === baseBranch.toLowerCase() || [branch, small].some((name) => isProtected(repository, name))) {
    throw new NotJudged(
      `Nothing was checked: the branch "${branch}" of this task is protected, and only a person changes it. Commit the work on another branch, and lock the tests from there with a new task name.`,
    );
  }
}

function demandNoOtherBranch(facts) {
  const { repository, commit, lock } = facts;
  const ref = refOf(facts);
  const isInTheWay = (name) => {
    const [ours, theirs] = [ref, name].map((text) => `${text.toLowerCase()}/`);
    return ours.startsWith(theirs) || theirs.startsWith(ours);
  };
  const refs = repository.git('for-each-ref', '--format=%(refname)', 'refs/heads').split('\n').filter(isInTheWay);
  const other = refs.find((name) => name !== ref || repository.commitOf(name) !== commit);
  if (other) {
    const name = other.replace('refs/heads/', '');
    const problem =
      other === ref
        ? 'this project already has it with another commit'
        : `this project has the branch "${name}", and git cannot keep both names on every computer`;
    throw new NotJudged(
      `The branch "${lock.branch}" cannot be published: ${problem}. The branch "${name}" is never moved or overwritten. A person looks at it, and renames or removes it when it is not needed.`,
    );
  }
}

function demandNoHookOfTheProject({ repository, tree, settings }) {
  const named = repository.tryGit('config', '--type=path', 'core.hooksPath');
  if (named && !isAbsolute(named)) {
    throw new NotJudged(
      `Nothing was checked: core.hooksPath is "${named}", which is not a full path. Git would look for hooks in the files of the commit, so the gatekeeper does not publish with it. Leave out --publish, and let a person push the commit after the approval. Or let the user decide to remove the setting.`,
    );
  }
  const own = settings.ownHooks ? posix.join(settings.ownHooks.replaceAll('\\', '/'), 'pre-push') : null;
  const active = resolve(repository.folder, repository.git('rev-parse', '--git-path', 'hooks'), 'pre-push');
  const isForeign = existsSync(active) && readFileSync(active, 'utf8') !== OUR_PRE_PUSH;
  if (isForeign || (own && (tree.has(own) || existsSync(join(repository.folder, own))))) {
    throw new NotJudged(
      `Nothing was checked: the hook ${isForeign ? active : own} would not run at the push, because the gatekeeper only runs the one that checks/hooks/turn-on.mjs writes. When it comes from an older version of the checks, run node checks/hooks/turn-on.mjs again. Otherwise leave out --publish, and let a person push the commit after the approval.`,
    );
  }
}

export function checkLocalBranch(facts) {
  demandBranchOfItsOwn(facts);
  demandNoOtherBranch(facts);
}

export function checkPublishBranch(facts) {
  checkLocalBranch(facts);
  demandNoHookOfTheProject(facts);
}

export function makeBranch(facts) {
  const { repository, commit } = facts;
  demandNoOtherBranch(facts);
  if (repository.commitOf(refOf(facts))) {
    return false;
  }
  const problem = 'The commit is approved but not published: git could not make its branch. Look at the output.';
  readGit(repository, ['update-ref', refOf(facts), commit, NO_COMMIT], problem);
  return true;
}

export function removeBranch(facts) {
  const problem = `Git could not remove the branch "${facts.lock.branch}", which was made to publish. Remove it yourself.`;
  readGit(facts.repository, ['update-ref', '-d', refOf(facts), facts.commit], problem);
}

export function isOnOrigin(facts) {
  const { repository, commit, lock } = facts;
  try {
    const found = readGit(repository, ['ls-remote', 'origin', refOf(facts)], 'Git could not reach origin.');
    return found.toString().split('\t')[0] === commit;
  } catch {
    return repository.commitOf(`refs/remotes/origin/${lock.branch}`) === commit;
  }
}
