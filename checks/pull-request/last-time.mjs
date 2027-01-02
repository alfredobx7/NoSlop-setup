const keyFor = (branch) => `branch.${branch}.noslopPullRequest`;

export const readLastTime = (repository) => JSON.parse(repository.tryGit('config', keyFor(repository.branch)) ?? '{}');

export const saveForNextTime = (repository, text) =>
  repository.git('config', '--local', keyFor(repository.branch), JSON.stringify(text));
