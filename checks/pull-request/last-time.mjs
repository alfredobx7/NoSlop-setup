const keyFor = (branch) => `branch.${branch}.noslopPullRequest`;

export const readLastTime = (repository) => JSON.parse(repository.tryGit('config', keyFor(repository.branch)) ?? '{}');

export const saveForNextTime = (repository, { target, title, body, remaining }) =>
  repository.git('config', '--local', keyFor(repository.branch), JSON.stringify({ target, title, body, remaining }));
