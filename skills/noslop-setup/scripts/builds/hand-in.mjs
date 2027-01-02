import { isApproval, RETELL, runningTask } from './start.mjs';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Repository } from '../../templates/shared/checks/git.mjs';
import { collect, demandFiles, projectFolder } from './collect.mjs';
import { describe } from './describe.mjs';
import { giveNewRound } from './new-round.mjs';
import { waitingTasks } from './queue.mjs';
import { readBuild, saveBuild } from './records.mjs';
import { text } from './text-field.mjs';
import { claimTurn } from './turn.mjs';

export const HAND_IN_TOOL = {
  name: 'hand_in',
  description:
    'Gives unsaved files in the project folder to the gatekeeper: text that you wrote, or code from a time when the user had opened the lock. Nothing is written by another agent. Ordinary documents, such as README.md and .md files in docs, only need the quick checks. With any other file, every test, every check and the independent review must pass. Before you ask for the approval, show the user the name of every file. An approved change becomes a pull request, and only the user merges. After a refusal, correct the files and hand them in again with the same name.',
  inputSchema: {
    type: 'object',
    properties: {
      name: text('A short name in English, with small letters, digits and -. It is also the name of the branch.'),
      files: {
        type: 'array',
        minItems: 1,
        items: text('The path of one file from the folder of the project, with /.'),
        description: 'Only the files of this change. A removed file is named too.',
      },
      message: text(
        'The text of the pull request: a short title, an empty line, and then "## What\'s new" and "## Why", each with a few plain sentences.',
      ),
      approval: text('The exact words that the user approved this change with. Never write them yourself.'),
    },
    required: ['name', 'files', 'message', 'approval'],
    additionalProperties: false,
  },
};

const MOST_STARTS = 5;
const isText = (value) => typeof value === 'string' && value.trim() !== '';

function demandFileNames(files) {
  if (!Array.isArray(files) || files.length === 0 || !files.every(isText) || new Set(files).size < files.length) {
    throw new Error('Name each file of the change once in "files".');
  }
}

function demandHandIn(known, { message, approval }) {
  if (!isText(message)) throw new Error('Give the text of the pull request in "message".');
  if (!isApproval(approval)) throw new Error(`Nothing was handed in, because the user has not approved it. ${RETELL}`);
  if (known && !known.isHandIn) throw new Error('This name belongs to another task. Use a new name.');
  if (known?.starts >= MOST_STARTS) {
    throw new Error(`${describe(known)}\nIt was handed in ${MOST_STARTS} times. Ask the user what to do.`);
  }
  if (known?.state === 'done') throw new Error(`${describe(known)}\nUse a new name for a new change.`);
}

function demandNewChecks({ folder }) {
  if (existsSync(join(folder, 'checks', 'only-text'))) return;
  throw new Error(
    'Nothing was handed in: the installed checks are older and cannot judge files from the project folder. Ask the user to update the checks.',
  );
}

export async function prepare(repository, { name, message, approval }, change) {
  demandNewChecks(repository);
  if (waitingTasks(repository).some((task) => task.name === name)) {
    throw new Error('This name belongs to another task. Use a new name.');
  }
  const release = await claimTurn(repository, name);
  if (!release) {
    const running = (await runningTask(repository)) ?? 'Another task';
    throw new Error(`Nothing was handed in: ${running} is running now. Hand in the files again when it is finished.`);
  }
  try {
    const known = readBuild(repository, name);
    demandHandIn(known, { message, approval });
    if (change.files) demandFiles(new Repository(projectFolder(repository)), change.files);
    if (known) await giveNewRound(repository, name);
    const { starts = 0, refusedCommit } = known ?? {};
    const fresh = { name, task: message, approval, ...change, isHandIn: true, state: 'collect' };
    saveBuild(repository, { ...fresh, starts: starts + 1, refusedCommit });
  } finally {
    await release();
  }
}

export async function handIn(given, { repository, run }) {
  demandFileNames(given.files);
  await prepare(repository, given, { files: given.files });
  await run(given.name);
  return [
    describe(readBuild(repository, given.name)),
    'The files in this change:',
    ...given.files.map((file) => `- ${file}`),
  ].join('\n');
}

export const collectStep = (repository) => async (build) => {
  const commit = await collect(repository, { ...build, message: build.task });
  return { state: 'judge', commit };
};

export const noteFor = (repository, { isHandIn, files, state }) =>
  isHandIn && files && state === 'done'
    ? `The files are still unsaved in ${projectFolder(repository)}. After the merge the user puts them aside with git stash --include-untracked, and then gets the merged ones with git pull.`
    : undefined;
