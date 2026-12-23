import { readReceipt } from '../receipt.mjs';

const NEWEST_BRANCHES = 30;

const linesOf = (text) => text.split('\n').filter(Boolean);

function newestBranches(repository) {
  const lines = linesOf(
    repository.git(
      'for-each-ref',
      '--sort=-committerdate',
      `--count=${NEWEST_BRANCHES}`,
      '--format=%(objectname) %(tree) %(refname:lstrip=2)',
      'refs/heads',
    ),
  );
  return lines.map((line) => line.split(' ')).map(([commit, tree, name]) => ({ commit, tree, name }));
}

function commitsBelow(commit, parents) {
  const seen = new Set();
  const next = [...parents.get(commit)];
  while (next.length > 0) {
    const current = next.pop();
    if (parents.has(current) && !seen.has(current)) {
      seen.add(current);
      next.push(...parents.get(current));
    }
  }
  return seen;
}

export function greenBranches(repository, base) {
  const green = newestBranches(repository).filter(
    ({ commit, tree }) => readReceipt(repository, tree)?.commit === commit,
  );
  if (green.length === 0) {
    return [];
  }
  const history = linesOf(
    repository.git('rev-list', '--parents', ...green.map(({ commit }) => commit), ...(base ? ['--not', base] : [])),
  );
  const parents = new Map(history.map((line) => line.split(' ')).map(([commit, ...above]) => [commit, above]));
  const waiting = green
    .filter(({ commit }) => parents.has(commit))
    .map((branch) => ({ ...branch, below: commitsBelow(branch.commit, parents) }));
  return waiting.map(({ name, commit, below }) => {
    const candidates = waiting.filter((other) => below.has(other.commit));
    const nearest = candidates.find((candidate) =>
      candidates.every((other) => other.commit === candidate.commit || candidate.below.has(other.commit)),
    );
    return { name, commit: commit.slice(0, 7), buildsOn: nearest?.name ?? null };
  });
}
