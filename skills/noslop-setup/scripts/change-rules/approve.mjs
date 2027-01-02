import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { showChange, withNothingHidden } from '../../templates/shared/checks/gatekeeper/approve-files.mjs';
import { readGit } from '../../templates/shared/checks/gatekeeper/git-data.mjs';
import { readSettings, SETTINGS_FILE } from '../../templates/shared/checks/settings.mjs';
import { waitingTasks } from '../builds/queue.mjs';
import { claimTurn, whoseTurn } from '../builds/turn.mjs';
import { hostRoot, problemWithMode, verifiedBinding } from '../flow/agent-mode.mjs';
import { prove } from '../flow/proofs.mjs';
import { readSetup } from '../flow/record.mjs';
import { stepsFor } from '../flow/steps.mjs';
import { finishMove, savePlan } from '../follow-main/follow-main.mjs';
import { composeProposal, readProposal, removeProposal, rulesNow } from './proposal.mjs';

const YES = 'yes';
const WHO = 'A change of the rules';
const BEFORE_THE_CHECK = ['checks', 'agent-hooks'];
const AFTER_THE_CHECK = ['git-hooks', 'green'];

function setupWith(repository, setup, commit) {
  const { hooks } = readSettings(repository.read(commit, SETTINGS_FILE));
  const { consent, placement } = setup.records;
  return {
    ...setup,
    draft: { ...setup.draft, proven: commit },
    records: { ...setup.records, consent: { ...consent, hooks }, placement: { ...placement, commit } },
  };
}

async function demandProofs(repository, setup, names) {
  const needed = stepsFor(setup);
  for (const name of names.filter((one) => needed.includes(one) && setup.records[one]?.state === 'done')) {
    const problem = await prove(repository, setup, name);
    if (problem) throw new Error(problem);
  }
}

function withSameAgents(repository, setup, commit) {
  if (!setup.records['agent-sandbox']) return setup;
  const id = randomUUID();
  const receipt = JSON.stringify(verifiedBinding(repository, setup.records.consent, commit));
  writeFileSync(join(hostRoot(), `verified-${id}.json`), receipt, { flag: 'wx', mode: 0o600 });
  const proof = { ...setup.records['agent-sandbox'], commit, id };
  return { ...setup, records: { ...setup.records, 'agent-sandbox': proof } };
}

async function tryRules(repository, { old, now, commit }, check) {
  const next = setupWith(repository, old, commit);
  savePlan(old, now, true);
  try {
    readGit(repository, ['reset', '--quiet', '--hard', commit], 'Git could not lay out the new rules.');
    await demandProofs(repository, next, BEFORE_THE_CHECK);
    await check();
    await demandProofs(repository, next, AFTER_THE_CHECK);
    savePlan(withSameAgents(repository, next, commit), commit, true);
  } catch (error) {
    throw new Error(`The old rules are in force again, because the new ones did not hold. ${error.message}`, {
      cause: error,
    });
  } finally {
    finishMove(repository);
  }
}

async function approveInTurn(repository, name, { ask, show, check }) {
  finishMove(repository);
  const now = rulesNow(repository);
  const proposal = readProposal(repository, name);
  if (!proposal) throw new Error(`There is no proposal with the name "${name}".`);
  const old = readSetup(repository);
  const unproven = old.records['agent-sandbox'] && problemWithMode(repository, old);
  if (unproven) throw new Error(unproven);
  const { commit, changes } = await composeProposal(repository, now, proposal);
  const files = changes.map((path) => ({ path }));
  showChange(repository, { commit, mainCommit: now, files }, show);
  show(`\nThe reason that the agent gives: ${withNothingHidden(proposal.reason)}`);
  const answer = await ask(
    `\nThese files are the rules that judge the code, and they run on this computer. Nothing above is hidden, and \\u{...} is a character that you cannot see. Read every line, and look for a check that is turned off.\nWrite ${YES} to approve exactly this. The checks are then run with the new rules: `,
  );
  if (answer.trim().toLowerCase() !== YES) throw new Error('Nothing was approved, and the rules are the same.');
  await tryRules(repository, { old, now, commit }, check);
  removeProposal(repository, name);
  return 'The new rules are in force for this copy. Nothing was sent to GitHub.';
}

export async function approveRules(repository, name, tools) {
  const release = await claimTurn(repository, WHO);
  if (!release) {
    throw new Error(
      `Nothing was changed: ${(await whoseTurn(repository)) ?? 'another task'} is running. Wait until it is finished.`,
    );
  }
  try {
    return await approveInTurn(repository, name, tools);
  } finally {
    if (waitingTasks(repository).length > 0) {
      tools.show('Tasks wait in the queue. Ask the agent to go on with them.');
    }
    await release();
  }
}
