import { hideSecretsInText } from '../hide-in-text.mjs';
import { SECRETS } from '../secrets.mjs';
import { settingsFor } from '../settings-for.mjs';
import { verify } from '../verify.mjs';
import { aiLinesIn, isAi, isAiBranch } from './ai-names.mjs';
import { isChosen } from './chosen.mjs';
import { checkOwnHooks } from './own-hooks.mjs';
import { isProtected } from './protected-branches.mjs';
import { Stop } from './stop.mjs';

const NOTHING = /^0+$/;
const SCREENSHOTS = 'refs/noslop/screenshots/';
const FIELD = '\x1f';
const COMMIT = '\x1e';

function readUpdates(input) {
  return input
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split(' '))
    .map(([, commit, target, old]) => ({
      commit,
      target,
      old,
      branch: target.startsWith('refs/heads/') ? target.slice('refs/heads/'.length) : null,
    }));
}

function checkTarget(repository, { commit, target, old, branch }) {
  if (branch && isProtected(repository, branch)) {
    throw new Stop(`Pushes to ${branch} are blocked. Push a branch and open a pull request. Only the user merges.`);
  }
  if (NOTHING.test(commit) || NOTHING.test(old) || old === commit) {
    return;
  }
  if (target.startsWith('refs/tags/')) {
    throw new Stop(`${target} is already published, and a published tag never moves. Make a new tag.`);
  }
  if (repository.tryGit('merge-base', '--is-ancestor', old, commit) === null) {
    throw new Stop(
      `This push would delete commits on ${target}, so it is blocked. Run git fetch, put your new commits on top of the remote branch, and push without --force.`,
    );
  }
}

function newCommits(repository, commit) {
  const format = `--format=%h${FIELD}%an${FIELD}%ae${FIELD}%cn${FIELD}%ce${FIELD}%B${COMMIT}`;
  return repository
    .git('log', '--no-show-signature', format, commit, '--not', '--remotes')
    .split(COMMIT)
    .map((text) => text.trim())
    .filter(Boolean)
    .map((text) => {
      const [hash, author, authorEmail, committer, committerEmail, message] = text.split(FIELD);
      return {
        hash,
        people: [
          { name: author, email: authorEmail },
          { name: committer, email: committerEmail },
        ],
        message,
      };
    });
}

const newFiles = (repository, commit) =>
  repository
    .git('log', '--format=', '--name-only', '--diff-filter=d', '-z', commit, '--not', '--remotes')
    .split(/[\0\n]/)
    .filter(Boolean);

const tagText = (repository, object) =>
  repository.git('cat-file', '-t', object) === 'tag'
    ? [{ hash: 'the tag', people: [], message: repository.git('cat-file', 'tag', object) }]
    : [];

async function checkTexts(repository, texts) {
  const named = !isChosen(repository, 'ai-names')
    ? []
    : texts.filter(({ people, message }) => people.some(isAi) || aiLinesIn(message).length > 0);
  if (named.length > 0) {
    throw new Stop(
      `An AI tool is named as author in: ${named.map(({ hash }) => hash).join(', ')}. Change those commits before the push. They are not published yet, so it is safe.`,
    );
  }
  if (
    isChosen(repository, 'check-push') &&
    texts.length > 0 &&
    settingsFor(repository, 'fast').tools.includes(SECRETS)
  ) {
    const messages = texts.map(({ message }) => message);
    const { value, problem } = await hideSecretsInText(repository, messages);
    if (problem || value.some((message, index) => message !== messages[index])) {
      throw new Stop(
        problem
          ? `The commit messages could not be searched for secrets. ${problem}`
          : 'A commit message has a secret in it. Rewrite that message before the push. If the secret is real, it must be replaced.',
      );
    }
  }
}

const hasOnlyImages = (repository, commits) =>
  commits.every(({ hash }) => repository.filesIn(hash).every((file) => file.endsWith('.png')));

async function checkUpdate(repository, update) {
  if (isChosen(repository, 'protect-main')) {
    checkTarget(repository, update);
  }
  if (NOTHING.test(update.commit)) {
    return;
  }
  if (isChosen(repository, 'ai-names') && update.branch && isAiBranch(update.branch)) {
    throw new Stop(`The branch name ${update.branch} names an AI tool. Rename it: git branch -m <new name>`);
  }
  const commits = newCommits(repository, update.commit);
  if (update.branch) {
    checkOwnHooks(repository, 'branch', [update.branch]);
    checkOwnHooks(
      repository,
      'commit-msg',
      commits.map(({ message }) => message),
    );
    checkOwnHooks(repository, 'files', newFiles(repository, update.commit));
  }
  await checkTexts(repository, [...commits, ...tagText(repository, update.commit)]);
  const isPictures = update.target.startsWith(SCREENSHOTS) && hasOnlyImages(repository, commits);
  const mustBeGreen = isChosen(repository, 'check-push') && commits.length > 0 && !isPictures;
  if (mustBeGreen && (await verify(repository, update.commit)) !== 0) {
    throw new Stop(
      'The push is stopped, because this exact commit has no green check. Run node checks/check.mjs, fix what it finds, and push again.',
    );
  }
}

export async function beforePush(repository, input) {
  for (const update of readUpdates(input)) {
    await checkUpdate(repository, update);
  }
}
