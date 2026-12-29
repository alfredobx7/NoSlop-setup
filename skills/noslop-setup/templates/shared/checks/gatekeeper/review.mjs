import { findSandbox } from '../agents/sandbox.mjs';
import { runAgent, whyItFailed } from '../agents/start.mjs';
import { outputOf } from '../results.mjs';
import { PERSONAL_PLACE } from '../personal-settings.mjs';
import { SETTINGS_FILE } from '../settings.mjs';
import { withReviewFolder } from './review-folder.mjs';
import { NotJudged, Stop } from './stop.mjs';
import { newVerdict } from './verdict.mjs';

const PLACES = `${SETTINGS_FILE} or ${PERSONAL_PLACE}`;
const LIMIT_FOR_CLAUDE = 2;

function demandReviewer({ task, commit, lock, reviewer }) {
  if (!reviewer) {
    throw new NotJudged(
      `The task "${task}" is not approved: its checks are green. No reviewer has looked at it yet, because "gatekeeper" names no "reviewer" in ${PLACES}. Review the commit ${commit} yourself before you merge it.`,
    );
  }
  if (reviewer.sandbox.toLowerCase() === lock.sandbox.toLowerCase()) {
    throw new NotJudged(
      `No reviewer was asked: the code was made in the sandbox "${lock.sandbox}", and nobody reviews their own work. A person names another sandbox for the "reviewer" in ${PLACES}.`,
    );
  }
}

function limitFor({ agent, name }, { limit }) {
  if (agent === 'codex' && limit !== undefined) {
    throw new NotJudged(
      `No reviewer was asked: codex in the sandbox "${name}" cannot use "limit". A person removes "limit" of the "reviewer" in ${PLACES}, and "minutes" stops it in time.`,
    );
  }
  return agent === 'claude' ? String(limit ?? LIMIT_FOR_CLAUDE) : undefined;
}

function judgeAnswer({ task, commit }, verdict, result) {
  const problem = whyItFailed(result);
  const { isApproved, needsFix } = verdict.read(result.stdout);
  const report = verdict.hideWord(result.stdout);
  if (!problem && isApproved) {
    const message = `The task "${task}" is approved: the checks are green and the reviewer found nothing that must change in the commit ${commit}. A person reads the report and merges exactly this commit.`;
    return { result: 'approved', commit, message, output: report };
  }
  if (!problem && needsFix) {
    throw new Stop('The commit is stopped: the reviewer found something to correct. Read the report.', report);
  }
  throw new NotJudged(
    `The reviewer gave no judgement. ${problem ?? 'The answer does not end with one clear verdict.'} Run the command again.`,
    verdict.hideWord(outputOf(result)),
  );
}

export async function askReviewer(facts) {
  demandReviewer(facts);
  const { reviewer, signal } = facts;
  const sandbox = await findSandbox(reviewer.sandbox, signal);
  const limit = limitFor(sandbox, reviewer);
  const verdict = newVerdict();
  const work = { ...reviewer, limit, task: verdict.question, canOnlyRead: true, signal };
  const result = await withReviewFolder(facts, sandbox, (place) => {
    facts.isBeingJudged = true;
    return runAgent(place, work);
  });
  return { approval: judgeAnswer(facts, verdict, result), isBeingJudged: false };
}
