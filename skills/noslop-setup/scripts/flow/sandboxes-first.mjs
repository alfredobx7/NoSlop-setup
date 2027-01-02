import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { allReviewers, reviewerIn } from '../../templates/shared/checks/gatekeeper/reviewer-settings.mjs';
import { SETTINGS_FILE } from '../../templates/shared/checks/settings.mjs';
import { binding, hostRoot, receiptFor, verifiedBinding } from './agent-mode.mjs';
import { verifyDraft, withReviewers } from './draft.mjs';
import { approvedCommit } from './placement.mjs';
import { checkReviewers, proveReaders, proveWriters, verifyBase } from './protected.mjs';
import { runCommand } from './run-command.mjs';

const UUID = /^[0-9a-f-]{36}$/;
const receiptOf = (id) => join(hostRoot(), `sandboxes-${id}.json`);

const settingsFrom = ({ sandbox, reserve }) => ({
  gatekeeper: { reviewer: { sandbox, ...(reserve ? { reserve: { sandbox: reserve } } : {}) } },
});

export function readReviewers({ reviewer: sandbox, reserve }) {
  if (!sandbox) throw new Error('Choose a separate reviewer with --reviewer <sandbox>.');
  reviewerIn(settingsFrom({ sandbox, reserve }));
  return { sandbox, ...(reserve ? { reserve } : {}) };
}

const asSaved = (value) => JSON.parse(JSON.stringify(value));
const reviewersOf = (config) => asSaved(allReviewers(reviewerIn(config)));

function plannedSettings(repository, { records: { reviewer } }) {
  const file = join(repository.folder, SETTINGS_FILE);
  return withReviewers(existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}, reviewer);
}

const agreed = (repository, setup) => ({
  ...binding(repository, setup.records.consent),
  reviewers: reviewersOf(plannedSettings(repository, setup)),
});

function demandTestProgram({ sandbox }, folder) {
  const { isGreen, output } = runCommand(sandbox, ['info'], { folder });
  if (isGreen) return;
  throw new Error(`${sandbox} does not answer, and the tests need it. Ask the user to install or start it.\n${output}`);
}

const TRIAL = { demandTestProgram, checkReviewers, proveReaders, proveWriters };

export async function proveSandboxes(
  repository,
  setup,
  { live, 'agent-test': agentTest, 'wait-for-login': pause },
  trial = TRIAL,
) {
  if (!live || !agentTest) {
    throw new Error('Ask the user before using the models. Then run done sandboxes --live --agent-test.');
  }
  if (process.env.NOSLOP_SBX || process.env.NOSLOP_GH) throw new Error('Remove tool overrides.');
  verifyDraft(repository, setup);
  const { consent } = setup.records;
  const tried = agreed(repository, setup);
  const config = plannedSettings(repository, setup);
  trial.demandTestProgram(consent, repository.folder);
  await trial.checkReviewers(config);
  await trial.proveReaders(config);
  await trial.proveWriters(repository, consent, setup.draft.base, pause);
  const receipt = receiptFor(tried, agreed(repository, setup));
  const id = randomUUID();
  mkdirSync(hostRoot(), { recursive: true, mode: 0o700 });
  writeFileSync(receiptOf(id), receipt, { flag: 'wx', mode: 0o600 });
  return { state: 'done', id };
}

function demandProvenSandboxes(repository, setup) {
  const id = setup.records.sandboxes?.id;
  const isProven =
    UUID.test(id ?? '') &&
    existsSync(receiptOf(id)) &&
    isDeepStrictEqual(JSON.parse(readFileSync(receiptOf(id), 'utf8')), agreed(repository, setup));
  if (isProven) return;
  throw new Error(
    'The agents, the reviewer or the sandbox are not the ones that were proven. Make a new copy with flow.mjs draft --from <this copy> in the project, and prove them there.',
  );
}

export async function bindToRules(repository, setup, verify = verifyBase) {
  demandProvenSandboxes(repository, setup);
  const commit = approvedCommit(repository, setup);
  const tried = verifiedBinding(repository, setup.records.consent, commit);
  await verify(repository, setup.records.consent, commit, setup.records.reviewer.sandbox);
  const settings = JSON.parse(repository.git('show', `${commit}:checks/settings.json`));
  if (!isDeepStrictEqual(reviewersOf(settings), agreed(repository, setup).reviewers)) {
    throw new Error('The reviewers in checks/settings.json are not the ones that were proven.');
  }
  const receipt = receiptFor(tried, verifiedBinding(repository, setup.records.consent, commit));
  const id = randomUUID();
  writeFileSync(join(hostRoot(), `verified-${id}.json`), receipt, { flag: 'wx', mode: 0o600 });
  return { state: 'done', commit, id };
}
