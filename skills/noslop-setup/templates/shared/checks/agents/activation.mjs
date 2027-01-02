import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { hasSameRules, planOfMove, provenCommit } from './rules-of-copy.mjs';

const setupFile = (repository) => join(repository.commonFolder, 'noslop', 'setup.json');

function holdsProvenRules(repository, setup, commit) {
  const proven = provenCommit(setup, commit);
  return proven === commit || hasSameRules(repository, proven, commit);
}

export function activeBase(repository, gatekeeper = false) {
  const file = setupFile(repository);
  const setup = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  const folder = realpathSync.native(repository.folder);
  const pin = `${folder}.active.json`;
  if (!setup?.draft && !existsSync(pin) && !existsSync(`${folder}.draft.json`)) return null;
  if (existsSync(planOfMove(folder))) {
    throw new Error(
      'This copy was interrupted on its way to the newest main or to new rules. Start or continue a task with the tool build, which finishes the move.',
    );
  }
  const invalid = new Error('Private setup is incomplete or changed. Verify a fresh setup before working.');
  try {
    const { commit, approved } = JSON.parse(readFileSync(pin, 'utf8'));
    if (
      !setup?.draft ||
      !isDeepStrictEqual(setup, approved) ||
      setup.draft.folder !== folder ||
      dirname(folder) !== realpathSync.native(join(homedir(), '.noslop', 'private-tasks')) ||
      setup.records.report?.state !== 'done' ||
      setup.records.placement?.commit !== commit ||
      repository.commitOf('HEAD') !== commit ||
      repository.branch !== 'setup/noslop' ||
      repository.git('remote').split('\n').includes('origin') ||
      !repository.isClean() ||
      !holdsProvenRules(repository, setup, commit)
    )
      throw invalid;
  } catch {
    throw invalid;
  }
  if (gatekeeper && setup.records.consent?.agentMode !== 'gatekeeper')
    throw new Error('Gatekeeper was not activated for this private setup.');
  return setup.records.placement.commit;
}
