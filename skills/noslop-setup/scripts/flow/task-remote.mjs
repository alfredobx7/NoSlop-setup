import { uploadCommand } from '../../templates/shared/checks/agents/registered.mjs';
import { Repository } from '../../templates/shared/checks/git.mjs';

export function connectTask(repository, task) {
  const command = uploadCommand(task.name);
  const source = new Repository(task.project);
  const remote = `sandbox-${task.name}`;
  const expected = `/sandbox/${task.name}`;
  const address = (repo) => repo.tryGit('remote', 'get-url', '--all', remote);
  if (address(source) !== expected) throw new Error('Unrecognized Docker sandbox transport.');
  const current = address(repository);
  const key = `remote.${remote}.uploadpack`;
  const configured = repository.tryGit('config', '--get-all', key);
  if (configured !== null && configured !== command) throw new Error('Unrecognized task transport.');
  if (current === null) repository.git('remote', 'add', remote, expected);
  if (address(repository) !== expected) throw new Error('A different remote already uses the task name.');
  if (configured === null) repository.git('config', '--local', key, command);
}
