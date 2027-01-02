import { findSandbox } from '../agents/sandbox.mjs';
import { runAgent, whyItFailed } from '../agents/start.mjs';
import { isOnlyText } from '../only-text/only-text.mjs';
import { outputOf } from '../results.mjs';
import { PERSONAL_PLACE } from '../personal-settings.mjs';
import { SETTINGS_FILE } from '../settings.mjs';
import { placeInMemory } from './memory.mjs';
import { makeNewFile } from './new-file.mjs';
import { warningFor } from './protected-files.mjs';
import { withReviewFolder } from './review-folder.mjs';
import { allReviewers, isSameSandbox } from './reviewer-settings.mjs';
import { asStop, NotJudged, Stop, warn } from './stop.mjs';
import { newVerdict } from './verdict.mjs';

const PLACES = `${SETTINGS_FILE} or ${PERSONAL_PLACE}`;
const LIMIT_FOR_CLAUDE = 2;
const ROLES = ['reviewer', 'reserve'];

class NoAnswer extends NotJudged {}

function demandReviewer({ task, commit, lock, reviewer }) {
  if (!reviewer) {
    throw new NotJudged(
      `The task "${task}" is not approved: its checks are green. No reviewer has looked at it yet, because "gatekeeper" names no "reviewer" in ${PLACES}. Review the commit ${commit} yourself before you merge it.`,
    );
  }
  const same = allReviewers(reviewer).findIndex((one) => lock.handIn === undefined && isSameSandbox(one, lock));
  if (same !== -1) {
    throw new NotJudged(
      `No reviewer was asked: the code was made in the sandbox "${lock.sandbox}", and nobody reviews their own work. A person names another sandbox for the "${ROLES[same]}" in ${PLACES}.`,
    );
  }
}

function limitFor({ agent, name }, { limit }) {
  if (agent === 'codex' && limit !== undefined) {
    throw new NotJudged(
      `The review could not start: codex in the sandbox "${name}" cannot use "limit". A person removes the "limit" of that sandbox in ${PLACES}, and "minutes" stops it in time.`,
    );
  }
  return agent === 'claude' ? String(limit ?? LIMIT_FOR_CLAUDE) : undefined;
}

const isFirstCorrection = ({ repository, task, started }) =>
  makeNewFile(placeInMemory(repository, 'sent-back', `${task}.json`), `${JSON.stringify({ started })}\n`);

function judgeAnswer(facts, { verdict, result, who }) {
  const { task, commit, attempt, attempts, protectedFiles } = facts;
  const problem = whyItFailed(result);
  const { isApproved, needsFix, saysFix, minor } = verdict.read(result.stdout);
  const report = verdict.hideWord(result.stdout);
  if (!problem && isApproved) {
    if (minor.length > 0 && facts.lock.handIn === undefined && attempt < attempts && isFirstCorrection(facts)) {
      throw new Stop(
        `The commit is sent back once: ${who} found nothing serious, only minor things. Correct them. What remains after that does not stop the commit.`,
        report,
      );
    }
    const message = `The task "${task}" is approved: the checks are green and ${who} found nothing that must change in the commit ${commit}.${warningFor(protectedFiles)} A person reads the report and merges exactly this commit.`;
    return { result: 'approved', commit, message, output: report, minor };
  }
  if (!problem && needsFix) {
    isFirstCorrection(facts);
    throw new Stop(
      `The commit is stopped: ${who} found something to correct. Read the report, and correct the minor findings too.`,
      report,
    );
  }
  const NoJudgement = problem && !saysFix ? NoAnswer : NotJudged;
  throw new NoJudgement(
    `Nothing was approved: ${who} gave no judgement. ${problem ?? 'The answer does not have its findings under the headings Serious and Minor, and one verdict that fits them.'} Run the command again.`,
    verdict.hideWord(outputOf(result)),
  );
}

async function ask(facts, reviewer, who) {
  const { signal } = facts;
  const sandbox = await findSandbox(reviewer.sandbox, signal);
  const limit = limitFor(sandbox, reviewer);
  const verdict = newVerdict();
  const work = { ...reviewer, limit, task: verdict.question, canOnlyRead: true, signal };
  const result = await withReviewFolder(facts, sandbox, (place) => {
    facts.isBeingJudged = true;
    return runAgent(place, work);
  });
  return { approval: judgeAnswer(facts, { verdict, result, who }), isBeingJudged: false };
}

async function askReserve(facts, before) {
  const { reserve } = facts.reviewer;
  try {
    const { approval, ...rest } = await ask(facts, reserve, `the reserve "${reserve.sandbox}"`);
    return { ...rest, approval: { ...approval, output: `${approval.output}\n${before}` } };
  } catch (error) {
    const stop = asStop(error);
    stop.output = `${before}\n${stop.output}`;
    throw stop;
  }
}

const approvalOfText = ({ task, commit }) => ({
  result: 'approved',
  commit,
  message: `The task "${task}" is approved: the commit ${commit} changes only ordinary text, and its checks are green. A person reads the text and merges exactly this commit.`,
  output: 'Only ordinary text is changed, so no reviewer was asked.',
  minor: [],
});

export async function askReviewer(facts) {
  if (isOnlyText(facts.repository, facts.mainCommit, facts.commit)) return { approval: approvalOfText(facts) };
  demandReviewer(facts);
  const { reviewer, signal } = facts;
  try {
    return await ask(facts, reviewer, 'the reviewer');
  } catch (error) {
    if (!(error instanceof NoAnswer) || !reviewer.reserve || signal.aborted) throw error;
    const reserve = reviewer.reserve.sandbox;
    const note = `The reviewer "${reviewer.sandbox}" gave no answer, so the reserve "${reserve}" reviews the commit.`;
    warn(note);
    return askReserve(facts, `${note}\n${error.output}`);
  }
}
