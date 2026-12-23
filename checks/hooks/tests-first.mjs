import { relative } from 'node:path';
import { SettingsError } from '../settings.mjs';
import { settingsFor } from '../settings-for.mjs';
import { isAgentHookOn } from './chosen.mjs';

const TOOL_SETTINGS = /\.config\.[cm]?[jt]s$/;
const keyFor = (branch) => `branch.${branch}.noslopNoNewTest`;

const isOnBranch = (repository) => repository.tryGit('symbolic-ref', '--quiet', 'HEAD') !== null;

export function saveNoNewTest(repository, reason) {
  if (!isOnBranch(repository)) {
    throw new Error('The reason belongs to a branch. Switch to a branch first.');
  }
  repository.git('config', '--local', keyFor(repository.branch), reason);
}

const reasonForNoNewTest = (repository) => repository.tryGit('config', '--local', keyFor(repository.branch));

function hasChangedTest(repository, settings) {
  const includeUncommitted = true;
  const { base } = repository.findBase(settings.base, 'HEAD', { includeUncommitted });
  return repository
    .changesSince(base, { includeUncommitted })
    .some(({ status, file, onlyMoved }) => status !== 'D' && !onlyMoved && settings.isTest(file));
}

function needsTest(repository, file) {
  const settings = settingsFor(repository, 'fast');
  const isProductCode = settings.isCode(file) && settings.countsAsCode(file) && !TOOL_SETTINGS.test(file);
  return isProductCode && !reasonForNoNewTest(repository) && !hasChangedTest(repository, settings);
}

export function needsTestFirst(repository, path) {
  try {
    return (
      isOnBranch(repository) &&
      isAgentHookOn(repository, 'tests-first') &&
      needsTest(repository, relative(repository.folder, path).replaceAll('\\', '/'))
    );
  } catch (error) {
    if (error instanceof SettingsError) {
      return false;
    }
    throw error;
  }
}
