import { activeBase } from '../../templates/shared/checks/agents/activation.mjs';
import { readHandoff, removeHandoff } from '../../templates/shared/checks/gatekeeper/handoff-record.mjs';
import { demandReadyText, textOfRequest } from '../../templates/shared/checks/gatekeeper/request-text.mjs';
import { NotJudged, Stop } from '../../templates/shared/checks/gatekeeper/stop.mjs';
import { Repository } from '../../templates/shared/checks/git.mjs';
import { beforePush } from '../../templates/shared/checks/hooks/before-push.mjs';
import { hasReceipt, readReceipt } from '../../templates/shared/checks/receipt.mjs';
import { settingsFor } from '../../templates/shared/checks/settings-for.mjs';
import { readSetup } from '../flow/record.mjs';
import { codeOnly } from './code-only.mjs';
import { makeLocalBranch, pushBranch, withCodeIn } from './deliver.mjs';
import { whyNotGitHub } from './place.mjs';
import { describeRequest, openRequest } from './pull-request.mjs';

const NO_COMMIT = '0'.repeat(40);

const KEEPS_RECORDS = 'checks/gatekeeper/handoff-record.mjs';

const isForTheAgent = (error) => error instanceof Stop && !(error instanceof NotJudged);

async function prepare(repository, settings, { name, commit, now }) {
  const ref = `refs/heads/${name}`;
  const made = await codeOnly(repository, { commit, now });
  await demandReadyText({ repository, commit, settings, isCopy: true });
  await beforePush(repository, `${ref} ${commit} ${ref} ${NO_COMMIT}\n`);
  return { ...made, text: textOfRequest(repository, commit) };
}

function forTheUser(repository, { commit, minor, protectedFiles }) {
  const { lookAt = [] } = readReceipt(repository, repository.treeOf(commit));
  const part = (title, lines) => (lines.length > 0 ? [title, ...lines.map((line) => `- ${line}`)] : []);
  return [
    ...part('Protected files are changed. Look at them before you merge:', protectedFiles),
    ...part('Minor findings that remain:', minor),
    ...part('Look at this yourself. It is not in the pull request:', lookAt),
  ];
}

async function deliver(repository, settings, { name, code, main, ...approved }) {
  const source = new Repository(readSetup(repository).draft.source);
  const why = whyNotGitHub(source, main);
  if (why !== null) {
    withCodeIn(source, repository, { code, name }, () => makeLocalBranch(source, { code, name }));
    return `The approved code is the branch "${name}" in the project ${source.folder}. Nothing was pushed. ${why} Only the user merges.`;
  }
  const described = await describeRequest(repository, settings, approved);
  withCodeIn(source, repository, { code, name }, () => pushBranch(source, { code, name }));
  return openRequest(repository, settings, { source, name, ...described });
}

function sendBack(repository, { name, commit }, advice) {
  removeHandoff(repository, name);
  repository.git('update-ref', '-d', `refs/heads/${name}`, commit);
  return { again: 'code', advice };
}

export async function handOver(repository, name) {
  const now = activeBase(repository);
  if (repository.read(now, KEEPS_RECORDS) === null) {
    return {
      state: 'done',
      result: `The approved code is the branch "${name}" in this copy. The checks of the copy are older and cannot make a pull request of it. Make a new copy with flow.mjs draft --from, which keeps the answers.`,
    };
  }
  const record = readHandoff(repository, name);
  if (record === null || !hasReceipt(repository, record.commit)) {
    return {
      again: 'judge',
      advice: 'The approval or its green receipt is not saved any more, so the code is judged again.',
    };
  }
  const { commit } = record;
  if (repository.commitOf(`refs/heads/${name}`) !== commit) {
    throw new Error(`Nothing was handed over: the branch "${name}" in the copy is not the commit that was approved.`);
  }
  const settings = settingsFor(repository, 'full');
  let prepared;
  try {
    prepared = await prepare(repository, settings, { name, commit, now });
  } catch (error) {
    if (isForTheAgent(error)) return sendBack(repository, { name, commit }, error.message);
    throw error;
  }
  const result = await deliver(repository, settings, { ...record, name, ...prepared });
  return { state: 'done', result: [result, ...forTheUser(repository, record)].join('\n') };
}
