import { readFileSync } from 'node:fs';
import { checkAndLog } from '../check-and-log.mjs';
import { hideSecretsInText } from '../hide-in-text.mjs';
import { SECRETS } from '../secrets.mjs';
import { SETTINGS_FILE } from '../settings.mjs';
import { settingsFor } from '../settings-for.mjs';
import { stagedTree } from '../staged-tree.mjs';
import { aiMentionsIn } from './ai-mentions.mjs';
import { isAgentSession } from './agent-session.mjs';
import { aiLinesIn, isAi } from './ai-names.mjs';
import { isChosen } from './chosen.mjs';
import { checkOwnHooks } from './own-hooks.mjs';
import { isProtected } from './protected-branches.mjs';
import { isReviewed } from './reviews.mjs';
import { Stop } from './stop.mjs';

const SCISSORS = /^.* -{8,} >8 -{8,}$/m;
const IDENTITY = /^(.*?) ?<([^>]*)> \d+ [+-]\d{4}$/;

function checkReview(repository) {
  if (isChosen(repository, 'review') && isAgentSession() && !isReviewed(repository, repository.tree)) {
    throw new Stop(
      'The commit is stopped, because no other agent has reviewed exactly this change. Run node checks/review.mjs and do what it says.',
    );
  }
}

async function checkStaged(repository) {
  if (repository.read(repository.tree, SETTINGS_FILE) === null) {
    throw new Stop(
      `The commit is stopped, because ${SETTINGS_FILE} is in the folder but not in the commit. Add it and commit again: git add --force ${SETTINGS_FILE}`,
    );
  }
  if ((await checkAndLog(repository, 'fast')) !== 0) {
    throw new Stop(
      'The commit is stopped, because a check failed. Fix what is listed above, add the fix with git add, and commit again. Do not use --no-verify.',
    );
  }
  if (stagedTree(repository) !== repository.tree) {
    throw new Stop(
      'The commit is stopped, because the index changed during the check. Look at git diff --cached and commit again.',
    );
  }
}

const stagedFiles = (repository) =>
  repository
    .changesSince(repository.commitOf('HEAD'), { includeUncommitted: true })
    .filter(({ status }) => status !== 'D')
    .map(({ file }) => file);

export async function beforeCommit(repository, { isMerge = false } = {}) {
  const { branch } = repository;
  if (isChosen(repository, 'protect-main') && isProtected(repository, branch)) {
    throw new Stop(
      `Commits on ${branch} are blocked, because ${branch} only changes through pull requests. Make a branch and commit there: git switch -c <name>`,
    );
  }
  checkOwnHooks(repository, 'files', stagedFiles(repository));
  if (isChosen(repository, 'check-commit')) {
    await checkStaged(repository);
  }
  if (!isMerge) {
    checkReview(repository);
  }
}

function checkPeople(repository) {
  for (const role of ['AUTHOR', 'COMMITTER']) {
    const [, name, email] = IDENTITY.exec(repository.git('var', `GIT_${role}_IDENT`)) ?? [];
    if (isAi({ name, email })) {
      throw new Stop(
        `The ${role.toLowerCase()} of this commit is an AI tool (${name}). Commits belong to a person. Set git config user.name and user.email to the user's own, and commit without --author.`,
      );
    }
  }
}

export async function checkMessage(repository, file) {
  const stopsAiNames = isChosen(repository, 'ai-names');
  if (stopsAiNames) {
    checkPeople(repository);
  }
  const message = readFileSync(file, 'utf8').split(SCISSORS)[0];
  checkOwnHooks(repository, 'commit-msg', [message]);
  const aiLines = stopsAiNames ? aiLinesIn(message) : [];
  if (aiLines.length > 0) {
    throw new Stop(
      `The commit message names an AI tool as author. Remove these lines and commit again:\n${aiLines.map((line) => `  ${line.trim()}`).join('\n')}`,
    );
  }
  const mentions = stopsAiNames ? aiMentionsIn(message) : [];
  if (mentions.length > 0) {
    throw new Stop(
      `The commit message names an AI tool: ${mentions.join(', ')}. Write "the agent", or give a file name in backticks.`,
    );
  }
  if (isChosen(repository, 'check-commit') && settingsFor(repository, 'fast').tools.includes(SECRETS)) {
    const { value, problem } = await hideSecretsInText(repository, message);
    if (problem || value !== message) {
      throw new Stop(
        problem
          ? `The commit message could not be searched for secrets. ${problem}`
          : 'The commit message has a secret in it. Write it without the secret. If the secret is real, it must be replaced.',
      );
    }
  }
}
