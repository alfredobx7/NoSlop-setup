import { readFileSync } from 'node:fs';
import { Repository } from './git.mjs';
import { namesAnAi } from './hooks/ai-mentions.mjs';
import { isAiBranch } from './hooks/ai-names.mjs';
import { commitTexts } from './hooks/commit-texts.mjs';
import { fileWithNewDesign } from './pull-request/design-changes.mjs';
import { problemsInPublished } from './pull-request/description.mjs';
import { settingsAt } from './settings-for.mjs';

function problemsInCommits(repository, base, head) {
  const target = `refs/remotes/origin/${base.ref}`;
  const isFetched = repository.tryGit('rev-parse', '--verify', '--quiet', target) !== null;
  return commitTexts(repository, head.sha, '--not', base.sha, ...(isFetched ? [target] : []))
    .filter(namesAnAi)
    .map(
      ({ hash }) =>
        `Commit ${hash} names an AI tool, in its text or as author. Write "the agent", and let commits belong to a person.`,
    );
}

function problemsWithAuthors(repository, { base, head }) {
  return [
    ...(isAiBranch(head.ref) ? [`The branch name ${head.ref} names an AI tool. Use a branch with another name.`] : []),
    ...problemsInCommits(repository, base, head),
  ];
}

function problemsInPullRequest({ title, body, head, base }) {
  const repository = new Repository(process.cwd());
  const settings = settingsAt(repository, base.sha) ?? settingsAt(repository, head.sha);
  if (!settings) {
    throw new Error('checks/settings.json is missing on both branches.');
  }
  const isNewDesign = settings.screenshots && fileWithNewDesign(repository, settings, base.sha, head.sha) !== null;
  return [
    ...problemsInPublished({ title, body: body ?? '' }, settings, { isNewDesign }),
    ...(settings.hooks.includes('ai-names') ? problemsWithAuthors(repository, { base, head }) : []),
  ];
}

try {
  const { pull_request: pullRequest } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const problems = problemsInPullRequest(pullRequest);
  console.log(
    problems.length === 0
      ? 'The text, the branch and the commits follow the rules.'
      : `The pull request has to change:\n${problems.map((problem) => `  - ${problem.replace(/\p{Cc}+/gu, ' ')}`).join('\n')}`,
  );
  process.exitCode = problems.length === 0 ? 0 : 1;
} catch (error) {
  console.error(`The pull request could not be read: ${error.message}`);
  process.exitCode = 2;
}
