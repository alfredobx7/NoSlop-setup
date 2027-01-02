import '../../templates/shared/checks/installed-programs.mjs';
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { activeBase } from '../../templates/shared/checks/agents/activation.mjs';
import { planOfMove, provenCommit } from '../../templates/shared/checks/agents/rules-of-copy.mjs';
import { readJson, writeWhole } from '../../templates/shared/checks/files.mjs';
import { readGit } from '../../templates/shared/checks/gatekeeper/git-data.mjs';
import { Repository } from '../../templates/shared/checks/git.mjs';
import { readSetup, saveSetup } from '../flow/record.mjs';
import { layRulesOn } from './lay-rules.mjs';
import { newestMain } from './newest-main.mjs';

const FETCH = ['fetch', '--no-tags', '--no-recurse-submodules', '--no-write-fetch-head', '--no-prune', '--refmap='];

const KNOWS_MOVES = 'checks/agents/rules-of-copy.mjs';

function movedSetup(setup, main, commit) {
  const draft = { ...setup.draft, base: main, proven: provenCommit(setup, setup.records.placement.commit) };
  return { ...setup, draft, records: { ...setup.records, placement: { ...setup.records.placement, commit } } };
}

export const savePlan = (setup, commit, turnsOnHooks = false) =>
  writeWhole(planOfMove(setup.draft.folder), JSON.stringify({ setup, commit, turnsOnHooks }));

function turnOnHooks(folder) {
  const program = join(folder, 'checks', 'hooks', 'turn-on.mjs');
  const { status, stderr } = spawnSync(process.execPath, [program], { cwd: folder, encoding: 'utf8' });
  if (status !== 0) {
    throw new Error(`The git hooks of the copy could not be turned on, so no task can start. ${stderr}`);
  }
}

export function finishMove(repository) {
  const folder = readSetup(repository)?.draft?.folder;
  const plan = planOfMove(folder);
  if (!folder || !existsSync(plan)) return;
  const { setup, commit, turnsOnHooks } = readJson(plan);
  const problem = 'The copy could not be moved to the newest main. Look at the output, and run it again.';
  readGit(repository, ['reset', '--quiet', '--hard', commit], problem);
  readGit(repository, ['update-ref', 'refs/heads/main', setup.draft.base], problem);
  if (turnsOnHooks) turnOnHooks(folder);
  writeWhole(`${folder}.draft.json`, JSON.stringify(setup.draft));
  saveSetup(repository, setup);
  writeWhole(`${folder}.active.json`, JSON.stringify({ commit, approved: readSetup(repository) }));
  rmSync(plan);
}

export function followMain(repository, afterPlan = () => undefined) {
  finishMove(repository);
  const now = activeBase(repository);
  if (now === null || repository.read(now, KNOWS_MOVES) === null) return null;
  const setup = readSetup(repository);
  const source = new Repository(setup.draft.source);
  const main = newestMain(source, setup.draft.base);
  if (main === setup.draft.base) return null;
  const problem = 'Nothing was started: git could not bring the newest main into the copy. The copy stays as it was.';
  readGit(repository, [...FETCH, '--', source.folder, main], problem);
  const commit = layRulesOn(repository, { main, now });
  savePlan(movedSetup(setup, main, commit), commit);
  afterPlan();
  finishMove(repository);
  return commit;
}
