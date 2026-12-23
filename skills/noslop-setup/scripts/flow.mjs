import { parseArgs } from 'node:util';
import { Repository } from '../templates/shared/checks/git.mjs';
import { readStarted, record, start } from './flow/change.mjs';
import { describe } from './flow/describe.mjs';
import { firstBroken } from './flow/proofs.mjs';
import { nextStep } from './flow/steps.mjs';

const HELP = `Usage: node flow.mjs <command>

Keeps the setup in order. A step that can be proven is proven here, and cannot be claimed.

  start [--again] [--main <branch>]  Choose the path from what the project holds. --again starts over.
                                     --main names the main branch when it cannot be found.
  status                             Show every step and what is next. Exit code 0 only when all is done and holds.
  done <step> --text "<words>"       What you told the user.
  done <step> --answer "<words>"     The exact answer of the user in chat.
  done <step> --command "<command>"  A command that must be green.
  done <step>                        A step that is proven here.
  done trial --error "<name>|<new file>|<text>"
                                     An error that this tool or check should stop. Can be repeated.
  decline <step> --answer "<words>"  The user said no to an optional step.`;
const NO_REPOSITORY = /not a git repository/i;

function openRepository() {
  try {
    return new Repository(process.cwd());
  } catch (error) {
    const reason = error.stderr || error.message;
    throw new Error(
      NO_REPOSITORY.test(reason)
        ? 'This folder is not a git repository. Tell the user why git is needed, and run git init -b main after a yes.'
        : `Git could not read this folder. Tell the user: ${reason}`,
      { cause: error },
    );
  }
}

function showStatus(repository) {
  const setup = readStarted(repository);
  const isFinished = nextStep(setup) === null;
  const broken = isFinished ? firstBroken(repository, setup, { isFinished }) : null;
  console.log(describe(setup, broken));
  return isFinished && !broken ? 0 : 1;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      again: { type: 'boolean' },
      main: { type: 'string' },
      text: { type: 'string' },
      answer: { type: 'string' },
      command: { type: 'string' },
      error: { type: 'string', multiple: true },
      help: { type: 'boolean', short: 'h' },
    },
  });
  const [command, name] = positionals;
  if (values.help || !['start', 'status', 'done', 'decline'].includes(command)) {
    console.log(HELP);
    return values.help ? 0 : 1;
  }
  const repository = openRepository();
  if (command === 'status') {
    return showStatus(repository);
  }
  const setup = command === 'start' ? start(repository, values) : await record(repository, command, name, values);
  console.log(describe(setup));
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
