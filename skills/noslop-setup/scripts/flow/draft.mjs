import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { prepareSource } from '../../templates/shared/checks/agents/host-state.mjs';
import { reviewerIn } from '../../templates/shared/checks/gatekeeper/reviewer-settings.mjs';
import { Repository } from '../../templates/shared/checks/git.mjs';
import { writeWhole } from '../../templates/shared/checks/files.mjs';
import { nameFiles, unsavedFiles } from '../../templates/shared/checks/unsaved-files.mjs';
import { isPersonal, named } from '../personal-choices.mjs';
import { placeInUse, savePlace } from '../project-side/project-side.mjs';
import { hostRoot, requireVerifiedMode } from './agent-mode.mjs';
import { answersOfCopy, withAnswersOf } from './carry-answers.mjs';
import { findPath } from './find-path.mjs';
import { readOrForget, readSetup, saveSetup } from './record.mjs';
import { SANDBOXES_FIRST } from './steps.mjs';

const canonical = realpathSync.native;
const marker = (folder) => `${folder}.draft.json`;

function keepIdentity(source, repository) {
  for (const name of ['user.name', 'user.email']) {
    const value = source.tryGit('config', '--get', name);
    if (value) repository.git('config', '--local', name, value);
  }
}

function followNewCopy(source, from, folder) {
  const setup = readSetup(source);
  if (setup?.copy && setup.copy === canonical(from)) saveSetup(source, { ...setup, copy: folder });
}

export function createDraft(source, { from = null, where } = {}) {
  const earlier = from === null ? null : answersOfCopy(source, from, verifyDraft);
  const base = source.commitOf('refs/heads/main');
  if (!base) {
    throw new Error(
      'A private setup compares with main, and this project has no branch named main. Commit first in a new project. If the main branch has another name, use the setup in the project itself with flow.mjs start. Git then sends the environment with the project, so ask the user first.',
    );
  }
  if (source.commitOf('HEAD') !== base) {
    throw new Error('Start from local main: git switch main. Your files were not moved.');
  }
  const unsaved = unsavedFiles(source);
  if (unsaved.length > 0) {
    throw new Error(
      `The private setup copies only committed files, and these are not committed: ${nameFiles(unsaved)}. Ask the user to commit or move them, and try again. Your files were not moved.`,
    );
  }
  mkdirSync(hostRoot(), { recursive: true, mode: 0o700 });
  const repository = new Repository(prepareSource(hostRoot(), source.folder, base));
  repository.git('branch', '-M', 'main');
  repository.git('switch', '-c', 'setup/noslop');
  const folder = canonical(repository.folder);
  const draft = { folder, source: canonical(source.folder), base };
  writeFileSync(marker(folder), JSON.stringify(draft), { flag: 'wx', mode: 0o600 });
  const place = where ?? placeInUse(source)?.where ?? earlier?.where;
  const isPartOfEarlierSetup = !where && !placeInUse(source) && Boolean(readOrForget(source)?.copy);
  const fresh = {
    ...(place ? { where: place, order: SANDBOXES_FIRST } : {}),
    draft,
    path: findPath(repository.filesNow()),
    mainBranch: 'main',
    records: {},
  };
  const setup = earlier ? { ...withAnswersOf(earlier, fresh), carried: earlier.carried } : fresh;
  keepIdentity(source, repository);
  saveSetup(repository, setup);
  if (place && !isPartOfEarlierSetup) savePlace(source, place, folder);
  if (from !== null) followNewCopy(source, from, folder);
  console.log(`Private setup: ${folder}`);
  return setup;
}

export function verifyDraft(repository, setup) {
  const folder = canonical(repository.folder);
  const draft = setup.draft;
  if (
    !draft ||
    draft.folder !== folder ||
    canonical(join(folder, '..')) !== canonical(hostRoot()) ||
    canonical(repository.commonFolder) !== join(folder, '.git') ||
    readFileSync(marker(folder), 'utf8') !== JSON.stringify(draft) ||
    repository.branch !== 'setup/noslop' ||
    repository.commitOf('refs/heads/main') !== draft.base ||
    repository.git('remote').split('\n').includes('origin')
  ) {
    throw new Error('Invalid private setup. Return to the original private setup folder.');
  }
}

export function requireChangeable(repository, setup) {
  if (setup?.draft && existsSync(`${setup.draft.folder}.active.json`)) {
    throw new Error(
      `This private setup was approved as a whole, so nothing in it changes this way. For a hook or another rule, ask the agent to prepare it with the tool rules, and approve it in your own terminal. For another reviewer, agent or sandbox, run flow.mjs draft in ${setup.draft.source}, and go through the steps there. This one keeps working until then.`,
    );
  }
  if (isPersonal(setup?.records.consent) && !setup.records['agent-sandbox']) return;
  if (setup?.draft && !setup.records['agent-sandbox']) {
    verifyDraft(repository, setup);
  } else {
    requireVerifiedMode(setup?.records.consent, repository);
  }
}

export function withReviewers(config, { sandbox, reserve }) {
  const gatekeeper = config.gatekeeper ?? {};
  const { reviewer } = gatekeeper;
  const chosen = { ...reviewer, sandbox, reserve: reserve && named(reserve, reviewer?.reserve) };
  return { ...config, gatekeeper: { ...gatekeeper, reviewer: chosen } };
}

export function configureReviewer(repository, setup, { sandbox, reserve }) {
  verifyDraft(repository, setup);
  if (!sandbox) throw new Error('Choose a separate reviewer with --reviewer <sandbox>.');
  const path = join(repository.folder, 'checks', 'settings.json');
  if (canonical(path) !== join(setup.draft.folder, 'checks', 'settings.json')) throw new Error('Unsafe settings path.');
  const config = withReviewers(JSON.parse(readFileSync(path, 'utf8')), { sandbox, reserve });
  reviewerIn(config);
  writeWhole(path, `${JSON.stringify(config, null, 2)}\n`);
  return sandbox;
}
