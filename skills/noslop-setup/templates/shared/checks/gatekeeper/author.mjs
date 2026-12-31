import { NotJudged, Stop } from './stop.mjs';

const SIGNS_AT_THE_ENDS = /^[\s.,:;<>"\\']+|[\s.,:;<>"\\']+$/g;

const asGitWrites = (text) => text.replace(SIGNS_AT_THE_ENDS, '').replace(/[<>\n]/g, '');

export function ownerOf(repository) {
  const [name, email] = ['user.name', 'user.email'].map((key) => repository.tryGit('config', '--get', key)?.trim());
  if (!name || !email) {
    throw new NotJudged(
      'Git does not know who owns this project: user.name or user.email is missing. Ask the user for them, and set them with git config.',
    );
  }
  return { name, email };
}

export function demandAuthor({ repository, commit }) {
  const { name, email } = ownerOf(repository);
  const people = repository
    .git('log', '-1', '--no-show-signature', '--format=%an%n%ae%n%cn%n%ce', commit)
    .trimEnd()
    .split('\n');
  const owner = [name, email, name, email].map(asGitWrites);
  if (people.map(asGitWrites).join('\n') !== owner.join('\n')) {
    throw new Stop(
      `The commit is stopped: its author and committer must be the person who owns the project, so that no agent is seen in the history. Run git config user.name "${name}", then git config user.email "${email}", and then git commit --amend --reset-author --no-edit.`,
    );
  }
}
