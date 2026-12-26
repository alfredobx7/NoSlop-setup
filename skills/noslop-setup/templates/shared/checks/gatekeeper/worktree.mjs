import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { bringAlong, withFolder } from '../code-copy.mjs';
import { LOCK_FILES } from '../environment/programs/package-managers.mjs';
import { makeOnlyOurHooks } from '../hooks/only-our-hooks.mjs';
import { readGit } from './git-data.mjs';
import { NotJudged, nameFirst, warn } from './stop.mjs';

const PACKAGE_FILES = [
  'package.json',
  'pyproject.toml',
  'requirements*.txt',
  'requirements/**',
  'setup.py',
  'setup.cfg',
  'Pipfile',
  ...Object.keys(LOCK_FILES),
].map((name) => `:(glob)**/${name}`);

function differentPackageFiles({ repository, mainCommit }) {
  const args = ['diff', '--name-only', '-z', mainCommit, '--', ...PACKAGE_FILES];
  const problem = 'Git could not compare the package files of the project folder. Look at the output.';
  return readGit(repository, args, problem).toString().split('\0').filter(Boolean);
}

function bringWhatIsNeeded(facts, place) {
  const { base, alsoCopy } = facts.settings;
  const packages = bringAlong(facts.repository, facts.commit, place, alsoCopy);
  readGit(facts.repository, ['-C', place, 'reset', '--quiet', '--hard'], 'Git could not restore the committed files.');
  const missing = alsoCopy.filter((file) => !existsSync(join(place, file)));
  const wrong = [...missing, ...(packages.length > 0 ? differentPackageFiles(facts) : [])];
  if (wrong.length > 0) {
    throw new NotJudged(
      `The checks did not run: in the project folder, ${nameFirst(wrong)} is missing or not the same as on the newest ${base}. Bring the project folder up to date with ${base}, install the packages, put the files of "alsoCopy" there, and run the command again.`,
    );
  }
}

async function removeWorktree(repository, folder, place, linkToGit) {
  try {
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  } catch {
    if (existsSync(place)) {
      writeFileSync(join(place, '.git'), linkToGit);
    }
  }
  const problem = `Git could not remove the worktree ${place}. Run git worktree remove --force on it.`;
  readGit(repository, ['worktree', 'remove', '--force', place], problem);
}

export const withPlainWorktree = (facts, work) =>
  withFolder(async (folder) => {
    const place = join(folder, 'project');
    const temporary = join(folder, 'temporary');
    mkdirSync(temporary);
    const onlyOurHooks = makeOnlyOurHooks(join(folder, 'hooks'));
    const failed = 'Git could not make a worktree for the commit. Look at the output.';
    readGit(facts.repository, ['worktree', 'add', '--quiet', '--detach', place, facts.commit], failed);
    const linkToGit = readFileSync(join(place, '.git'));
    try {
      const variables = { TMPDIR: temporary, TEMP: temporary, TMP: temporary, ...onlyOurHooks };
      return await work({ folder: place, variables });
    } finally {
      await removeWorktree(facts.repository, folder, place, linkToGit).catch(({ message }) => warn(message));
    }
  });

export const withWorktree = (facts, work) =>
  withPlainWorktree(facts, (place) => {
    bringWhatIsNeeded(facts, place.folder);
    return work(place);
  });
