import { writeWhole } from '../files.mjs';
import { findingLines } from './compose.mjs';
import { runGh } from './github.mjs';

const PULL_REQUEST_NUMBER = /\/pull\/(\d+)$/;
const MOST_ISSUES = '1000';
const MOST_SECONDS = 60;
const OPEN = 'OPEN';
const NOTHING_LEFT = 'Nothing remains.';

function whyItFailed({ startError, isTooSlow, exitCode, stderr }, mostSeconds) {
  if (isTooSlow) return `GitHub did not answer in ${mostSeconds} seconds.`;
  return startError?.message || stderr.trim() || `gh ended with exit code ${exitCode}.`;
}

const askerIn =
  (folder, mostSeconds) =>
  async (...args) => {
    const result = await runGh(['issue', ...args], { folder, mostSeconds });
    if (result.startError || result.isTooSlow || result.exitCode !== 0) {
      throw new Error(whyItFailed(result, mostSeconds));
    }
    return result.stdout.trim();
  };

const sameText = (one, other) => one.replaceAll('\r\n', '\n').trim() === other.trim();

async function findIssue(ask, project, title) {
  const mine = ['--repo', project, '--author', '@me', '--state', 'all', '--limit', MOST_ISSUES];
  const issues = JSON.parse(await ask('list', ...mine, '--json', 'url,title,body,state'));
  return issues.find((issue) => issue.title === title);
}

async function close(ask, known, bodyFile) {
  if (known?.state !== OPEN) return;
  writeWhole(bodyFile, NOTHING_LEFT);
  await ask('edit', known.url, '--body-file', bodyFile);
  await ask('close', known.url);
}

async function save(ask, { project, url, findings, bodyFile }) {
  const [, number] = PULL_REQUEST_NUMBER.exec(url);
  const title = `Minor findings that remain in pull request ${number}`;
  const known = await findIssue(ask, project, title);
  if (findings.length === 0) {
    await close(ask, known, bodyFile);
    return {};
  }
  const body = [`The review of ${url} found nothing serious. These remain:`, '', ...findingLines(findings)].join('\n');
  writeWhole(bodyFile, body);
  if (!known) {
    return { issue: await ask('create', '--repo', project, '--title', title, '--body-file', bodyFile) };
  }
  if (!sameText(known.body, body)) {
    if (known.state !== OPEN) await ask('reopen', known.url);
    await ask('edit', known.url, '--body-file', bodyFile);
  }
  return { issue: known.url };
}

export async function saveFindings(folder, given, mostSeconds = MOST_SECONDS) {
  try {
    return await save(askerIn(folder, mostSeconds), given);
  } catch ({ message }) {
    return { issueProblem: message };
  }
}
