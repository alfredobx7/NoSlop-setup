import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { Repository } from '../git.mjs';
import { readGit } from './git-data.mjs';
import { readRequest, saveApproval } from './protected-files.mjs';
import { NotJudged, runCommand, Stop } from './stop.mjs';
import { readCommand } from './task.mjs';

const USAGE = 'node checks/gatekeeper/approve-files.mjs <task>';
const YES = 'yes';
const INVISIBLE = /[^\P{C}\t]|[\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]|(?! )\p{Zs}/gu;
const HEXADECIMAL = 16;

export const withNothingHidden = (text) =>
  text.replace(INVISIBLE, (character) => `\\u{${character.codePointAt(0).toString(HEXADECIMAL)}}`);

function changeOf(repository, { commit, mainCommit }, path) {
  const args = ['diff', '--text', '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', mainCommit, commit];
  const problem = 'Git could not show the files. Nothing was approved. Look at the output.';
  return readGit(repository, [...args, '--', `:(literal)${path}`], problem).toString();
}

export function showChange(repository, request, show) {
  const paths = request.files.map(({ path }) => path);
  const longestFirst = paths
    .map((path) => changeOf(repository, request, path))
    .sort((one, other) => other.length - one.length);
  for (const line of longestFirst.join('').split('\n')) show(withNothingHidden(line));
  show(`\nProtected files: ${paths.length}. The longest change is shown first.`);
  for (const path of paths) show(`  ${withNothingHidden(path)}`);
}

export async function approveFiles(facts, { ask, show }) {
  const request = readRequest(facts);
  if (!request) {
    throw new Stop(`Nothing waits for an approval in the task "${facts.task}".`);
  }
  showChange(facts.repository, request, show);
  const answer = await ask(
    `\nThese files decide what is installed, what an agent is told or what judges the code. Nothing above is hidden, and \\u{...} is a character that you cannot see. A new package can change the tools that judge the next change. Read every line.\nWrite ${YES} to approve exactly this content for the task "${facts.task}": `,
  );
  if (answer.trim().toLowerCase() !== YES) {
    throw new Stop('Nothing was approved.');
  }
  saveApproval(facts, request);
  return { message: `Approved for the task "${facts.task}" only. Ask the agent to go on with the task.` };
}

export async function withPerson(work) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new NotJudged(
      'Nothing was approved: only a person can do this, in a terminal. An agent in a sandbox cannot reach this command.',
    );
  }
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await work({ ask: (question) => terminal.question(question), show: console.log });
  } finally {
    terminal.close();
  }
}

function approveInTerminal() {
  const { task } = readCommand({}, USAGE);
  return withPerson((person) => approveFiles({ repository: new Repository(process.cwd()), task }, person));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await runCommand(approveInTerminal);
}
