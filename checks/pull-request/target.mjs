import { SettingsError } from '../settings.mjs';
import { commitOnRemote } from './push.mjs';

const namesOf = (text) =>
  text
    .split('\n')
    .filter(Boolean)
    .map((ref) => ref.replace(/^refs\/(heads|remotes\/origin)\//, ''));

const branchesWith = (repository, commit) =>
  new Set(
    namesOf(
      repository.git('for-each-ref', '--format=%(refname)', '--contains', commit, 'refs/heads', 'refs/remotes/origin'),
    ),
  );

function sharedCommits(repository, base, name) {
  const tip = repository.commitOf(`refs/heads/${name}`) ?? repository.commitOf(`refs/remotes/origin/${name}`);
  return Number(repository.git('rev-list', '--count', `${base}..${repository.git('merge-base', tip, 'HEAD')}`));
}

function findRelatedBranch(repository, base, ignored) {
  const [first] = repository.git('rev-list', '--reverse', `${base}..HEAD`).split('\n');
  if (!first) {
    return null;
  }
  const same = branchesWith(repository, 'HEAD');
  const lower = [...branchesWith(repository, first)].filter(
    (name) => !same.has(name) && !ignored.includes(name) && name !== 'HEAD',
  );
  const counted = lower
    .map((name) => ({ name, count: sharedCommits(repository, base, name) }))
    .sort((a, b) => b.count - a.count);
  return counted[0]?.name ?? null;
}

function targetNow(repository, saved, main) {
  const tip = saved && commitOnRemote(repository, `refs/heads/${saved}`);
  const isMerged = tip && repository.tryGit('merge-base', '--is-ancestor', tip, `refs/remotes/origin/${main}`) !== null;
  return saved && saved !== main && (!tip || isMerged) ? main : saved;
}

export function findTarget(repository, settings, { base: wanted, text }, lastTarget) {
  const main = settings.base.replace(/^origin\//, '');
  const saved = targetNow(repository, lastTarget, main);
  const { base } = repository.findBase(settings.base, 'HEAD', { includeUncommitted: false });
  const related = saved ? null : findRelatedBranch(repository, base, [main, repository.branch]);
  if (related && !wanted) {
    throw new SettingsError(
      `This branch and ${related} share commits that are not merged yet. If this branch builds on ${related}, use --base ${related}. If it is the other way around, use --base ${main} with --text <file>.`,
    );
  }
  if (related && wanted === main && !text) {
    throw new SettingsError(
      `The first commit is also on ${related}, so its text may be about something else. Write the text for this pull request in a file and add --text <file>.`,
    );
  }
  const target = wanted ?? saved ?? main;
  if (!commitOnRemote(repository, `refs/heads/${target}`)) {
    throw new SettingsError(`${target} is not on GitHub yet. Open its pull request first.`);
  }
  return { target, isPart: target !== main };
}
