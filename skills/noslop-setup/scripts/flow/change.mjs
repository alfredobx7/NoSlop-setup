import { COMMITTED, demandClosedRun, demandLock, IN_FOLDER, openWhenReady } from '../early-lock/early-lock.mjs';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Repository } from '../../templates/shared/checks/git.mjs';
import { SETTINGS_FILE } from '../../templates/shared/checks/settings.mjs';
import { demandProjectSide, worksInProject } from '../project-side/project-side.mjs';
import { activate, place } from './placement.mjs';
import { configureReviewer, verifyDraft } from './draft.mjs';
import { proveAgentMode } from './protected.mjs';
import { demandChecksOnMain, newAgentMode } from './agent-mode.mjs';
import { carryToCopy } from './carry-answers.mjs';
import { findPath } from './find-path.mjs';
import { firstBroken, prove } from './proofs.mjs';
import { hookList, readChoice } from './hook-choice.mjs';
import { findMainBranch } from './protected-main.mjs';
import { choicesFor, isPersonal, readPlace, saveConsent, writePersonalHooks } from '../personal-choices.mjs';
import { showAllButGuards } from '../early-lock/guard-files.mjs';
import { readSandbox } from '../sandbox-choice.mjs';
import { isFromOlderVersion, readOrForget, readSetup, saveSetup } from './record.mjs';
import { lastLines, runCommand } from './run-command.mjs';
import { bindToRules, proveSandboxes, readReviewers } from './sandboxes-first.mjs';
import { isSandboxesFirst, mayDecline, nextStep, reopen, stepNamed } from './steps.mjs';

const stop = (message) => {
  throw new Error(message);
};

const hasNewCommitSinceGreen = (repository, { draft, records }) =>
  Boolean(draft && records.green && !records.report) && records.green.commit !== repository.commitOf('HEAD');

export function readStarted(repository) {
  const setup = readSetup(repository) ?? stop('The setup has not started. Run: node flow.mjs where');
  return isFromOlderVersion(setup)
    ? stop('This setup is from an older version, which had no list of hooks. Go through it again: node flow.mjs start')
    : hasNewCommitSinceGreen(repository, setup)
      ? reopen(setup, 'green')
      : setup;
}

const placeOf = (old) => (old?.where ? { where: old.where, ...(old.copy ? { copy: old.copy } : {}) } : {});

export function start(repository, { again, main }) {
  const old = again ? readOrForget(repository) : readSetup(repository);
  if (old?.draft) stop('Start a fresh private setup with draft in the original project.');
  const isUnfinished = old !== null && !isFromOlderVersion(old) && nextStep(old) !== null;
  if (isUnfinished && !again) {
    return main
      ? stop('The setup has already started. To change the main branch, run: start --again --main <branch>')
      : old;
  }
  const fresh = isUnfinished
    ? { path: old.path, mainBranch: main ? findMainBranch(repository, main) : old.mainBranch, records: {} }
    : { path: findPath(repository.filesNow()), mainBranch: findMainBranch(repository, main), records: {} };
  const setup = { ...fresh, ...placeOf(old) };
  saveSetup(repository, setup);
  return setup;
}

function checkOrder(setup, name) {
  const next = nextStep(setup);
  if (!next) {
    stop('Every step is already done. Use "start" to go through the setup once more.');
  }
  const isNewReviewer = name === 'reviewer' && next === 'sandboxes';
  if (name !== next && !isNewReviewer) {
    stop(`The next step is ${next}, not ${name ?? '(no step given)'}. ${stepNamed(next).todo}`);
  }
}

function wordsFrom(name, values) {
  const { asks, todo } = stepNamed(name);
  return values[asks]?.trim() || stop(`This step needs --${asks}. ${todo}`);
}

async function checkProof(repository, setup, name, { error }) {
  const problem = await prove(repository, setup, name, error);
  return problem ? stop(problem) : { state: 'done', commit: repository.commitOf('HEAD') };
}

function checkCommand(repository, setup, name, command) {
  const { isGreen, exitCode, output } = runCommand(command, [], { folder: repository.folder, shell: true });
  if (!isGreen) {
    saveSetup(repository, { ...setup, failed: { ...setup.failed, [name]: command } });
    stop(`${command} stopped with exit code ${exitCode}.\n${lastLines(output)}`);
  }
}

function checkThatAllHolds(repository, setup) {
  const broken = firstBroken(repository, setup, { isFinished: false });
  if (broken) {
    saveSetup(repository, broken.name === 'trial' ? reopen(setup, broken.name) : setup);
    stop(`The setup is not done, because ${broken.name} no longer holds. ${broken.problem}`);
  }
}

function readChoiceOrExplain(values) {
  try {
    return readChoice(values);
  } catch (error) {
    return stop(`${error.message}\nShow the user this list first:\n${hookList()}`);
  }
}

function writeReviewer(repository, setup) {
  const { reviewer } = setup.records;
  if (reviewer && existsSync(join(repository.folder, SETTINGS_FILE))) configureReviewer(repository, setup, reviewer);
}

const keepsPrivate = (repository, setup) =>
  isSandboxesFirst(setup) && setup.records.checks
    ? { placement: { state: 'done', ...place(repository, setup, 'private') } }
    : {};

function finish(repository, setup, name, values) {
  if (name === 'sandboxes') return proveSandboxes(repository, setup, values);
  if (name === 'agent-sandbox' && isSandboxesFirst(setup)) return bindToRules(repository, setup);
  if (name === 'checks' && isSandboxesFirst(setup)) writeReviewer(repository, setup);
  if (name === 'agent-sandbox')
    return proveAgentMode(repository, setup, values.live, values['agent-test'], values['wait-for-login']);
  if (name === 'agent-hooks' && isPersonal(setup.records.consent))
    writePersonalHooks(repository, setup.records.consent);
  const { asks } = stepNamed(name);
  if (asks === 'proof') {
    return checkProof(repository, setup, name, values);
  }
  const words = wordsFrom(name, values);
  if (asks === 'command') {
    checkCommand(repository, setup, name, words);
  }
  if (name === 'reviewer' && isSandboxesFirst(setup)) return { state: 'done', words, ...readReviewers(values) };
  if (name === 'reviewer') {
    const { reviewer: sandbox, reserve } = values;
    return { state: 'done', words, sandbox: configureReviewer(repository, setup, { sandbox, reserve }) };
  }
  if (name === 'placement') {
    checkThatAllHolds(repository, setup);
    return { state: 'done', words, ...place(repository, setup, values.keep) };
  }
  if (name === 'report') {
    checkThatAllHolds(repository, setup);
  }
  if (name === 'consent') {
    const choice = readChoiceOrExplain(values);
    const sandbox = readSandbox(values.sandbox);
    const mode = newAgentMode(values['agent-mode'], choice.agents, sandbox);
    const kept = readPlace(
      { ...values, choices: choicesFor(repository, setup, values.choices) },
      'agentMode' in mode ? mode.agentMode : undefined,
      Boolean(setup.draft),
    );
    if (worksInProject(setup)) demandProjectSide(new Repository(setup.draft.source), choice, setup.draft);
    if (mode.agentMode && !isPersonal(kept) && !setup.draft) demandChecksOnMain(repository);
    const shown = isPersonal(kept) ? [] : showAllButGuards(repository);
    if (shown.length > 0)
      console.log(
        `Git sees ${shown.join(' and ')} again, because the project holds the choices. Tell the user, and look for keys in them before a commit.`,
      );
    const own = isPersonal(kept) ? saveConsent(repository, { ...choice, sandbox }, values) : {};
    return { state: 'done', words, ...choice, sandbox, ...mode, ...kept, ...own };
  }
  return { state: 'done', words };
}

function decline(setup, name, { answer }) {
  const { asks, todo } = stepNamed(name);
  if (!mayDecline(setup.path, name)) {
    stop(`${name} cannot be skipped. ${todo}`);
  }
  if (asks === 'command' && !setup.failed?.[name]) {
    stop(`Run the tests first, with "done ${name}", so the user knows what they say no to. ${todo}`);
  }
  return { state: 'declined', words: answer?.trim() || stop('Give the exact answer of the user with --answer.') };
}

const SETTINGS_OF_RUN = {
  sandbox: [IN_FOLDER],
  'git-hooks': [IN_FOLDER],
  green: [COMMITTED, IN_FOLDER],
  trial: [COMMITTED, IN_FOLDER],
  placement: [COMMITTED, IN_FOLDER],
};

export async function record(repository, command, name, values) {
  demandLock(repository);
  const setup = readStarted(repository);
  if (setup.draft) verifyDraft(repository, setup);
  checkOrder(setup, name);
  if (Object.hasOwn(SETTINGS_OF_RUN, name)) demandClosedRun(repository, SETTINGS_OF_RUN[name]);
  const result = command === 'done' ? await finish(repository, setup, name, values) : decline(setup, name, values);
  const placement = name === 'report' ? keepsPrivate(repository, setup) : {};
  const changed = { ...setup, records: { ...setup.records, ...placement, [name]: result } };
  if (name === 'report' && setup.draft && changed.records.placement) activate(repository, changed);
  saveSetup(repository, changed);
  openWhenReady(repository);
  const isAnswered = name === 'consent' || (name === 'choices' && result.state === 'declined');
  const note = isAnswered ? carryToCopy(changed) : null;
  if (note) console.log(note);
  return changed;
}
