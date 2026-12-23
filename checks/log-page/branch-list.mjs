import { greenBranches } from './green-branches.mjs';

const FIELD = '\x1f';

function buildsOnIn(repository, base) {
  if (base === null) {
    return new Map();
  }
  try {
    return new Map(greenBranches(repository, base).map(({ name, buildsOn }) => [name, buildsOn]));
  } catch {
    return new Map();
  }
}

export function localBranches(repository, base = null) {
  const buildsOn = buildsOnIn(repository, base);
  const format = ['%(refname:lstrip=2)', '%(objectname)', '%(committerdate:iso-strict)', '%(contents:subject)'].join(
    FIELD,
  );
  return repository
    .git('for-each-ref', '--sort=-committerdate', `--format=${format}`, 'refs/heads')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [name, commit, date, title] = line.split(FIELD);
      return { name, commit, date, title, buildsOn: buildsOn.get(name) ?? null };
    });
}

function stateOf(name, latest, local, now) {
  if (!latest) {
    return 'not checked';
  }
  if (latest.result === 'running') {
    return 'running';
  }
  if (local === null) {
    return 'unknown';
  }
  if (!now) {
    return name === 'no branch' ? 'checked' : 'deleted';
  }
  return now.commit === latest.commit ? 'checked' : 'changed';
}

function latestOf(runs) {
  if (runs[0]?.result === 'running') {
    return runs[0];
  }
  const finished = runs.filter(({ result }) => result !== 'running');
  return finished.find(({ mode }) => mode === 'full') ?? finished[0] ?? null;
}

export function listBranches(runs, local) {
  const names = [...new Set([...runs.map(({ branch }) => branch), ...(local ?? []).map(({ name }) => name)])];
  const branches = names.map((name) => {
    const own = runs.filter(({ branch }) => branch === name).sort((a, b) => b.started.localeCompare(a.started));
    const now = local?.find((branch) => branch.name === name);
    const latest = latestOf(own);
    return {
      name,
      runs: own,
      latest,
      title: latest?.title ?? now?.title ?? name,
      time: own[0]?.started ?? now?.date,
      state: stateOf(name, latest, local, now),
      buildsOn: now?.buildsOn ?? null,
    };
  });
  return branches.sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
}
