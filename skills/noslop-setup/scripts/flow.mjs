import { createDraft } from './flow/draft.mjs';
import { parseArgs } from 'node:util';
import { Repository } from '../templates/shared/checks/git.mjs';
import { changeHooks } from './flow/change-hooks.mjs';
import { readStarted, record, start } from './flow/change.mjs';
import { changeSandbox } from './flow/change-sandbox.mjs';
import { describe } from './flow/describe.mjs';
import { hookList, risksOf } from './flow/hook-choice.mjs';
import { firstBroken } from './flow/proofs.mjs';
import { nextStep } from './flow/steps.mjs';
import { brokenCopy, chooseWhere, whereQuestion } from './flow/where.mjs';
import { CHECKS } from './update/check-files.mjs';
import { readList } from './update/installed-files.mjs';

const HELP = `Usage: node flow.mjs <command>

Keeps the setup in order. A step that can be proven is proven here, and cannot be claimed.

  where                              Show the question about where the environment should be.
  where --use <shared, personal, copy or both> --answer "<words>" [--again]
                                     Start there. --again starts over in the project.
  draft [--from <older copy>]        Start in a private local copy of main, without publishing.
                                     --from keeps the answers of an older copy, and proves everything again.
  done reviewer --reviewer <sandbox> [--reserve <sandbox>] --answer <words>
                                     The reserve reviews only when the reviewer gives no answer.
  done placement --keep <private|local-main|share> --answer <words>
  start [--again] [--main <branch>]  Choose the path from what the project holds. --again starts over.
                                     --main names the main branch when it cannot be found.
  status                             Show every step and what is next. Exit code 0 only when all is done and holds.
  done <step> --text "<words>"       What you told the user.
  done <step> --answer "<words>"     The exact answer of the user in chat.
  done <step> --command "<command>"  A command that must be green.
  done <step>                        A step that is proven here.
  done trial --error "<name>|<new file>|<text>"
                                     An error that this tool or check should stop. Can be repeated.
  decline <step> --answer "<words>"  The user said no to an optional step.
  done consent --hooks <names, all or none> --agents <claude, codex, all or none>
               --sandbox <docker, podman or none> [--agent-mode <local, sandbox or gatekeeper>] --answer "<words>"
               [--choices <project or personal> [--reviewer <sandbox> [--reserve <sandbox>]]]
                                     One yes to the whole list, without what the user said no to.
                                     With personal, the choices stay on this computer and git never sends them.
  hooks                              Show every hook, what it does and the risk without it.
  hooks --off <names> --answer "<words>"
                                     Take away a hook, at any time. --on adds one.
  sandbox --use <docker, podman or none> --answer "<words>" [--image <name>] [--setup <command>] [--install <command>]
                                     Change where the tests run, at any time.`;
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

function keptNote({ folder }) {
  const kept = [...(readList(folder, CHECKS)?.kept ?? [])].map((file) => `${CHECKS}/${file}`);
  return kept.length > 0 ? `\nThe user keeps an own version of: ${kept.join(', ')}. Tell the user.` : '';
}

function showStatus(repository) {
  const setup = readStarted(repository);
  const isFinished = nextStep(setup) === null;
  const broken = isFinished ? (firstBroken(repository, setup, { isFinished }) ?? brokenCopy(setup)) : null;
  console.log(`${describe(setup, broken)}${keptNote(repository)}`);
  return isFinished && !broken ? 0 : 1;
}

function showChange({ hooks }) {
  const risks = risksOf(hooks);
  console.log(
    [
      `Hooks that are on: ${hooks.join(', ') || 'none'}.`,
      ...(risks.length > 0 ? ['Off, with the risk:', ...risks] : []),
      'Now run node checks/hooks/turn-on.mjs, commit on a branch, and run node checks/check.mjs.',
    ].join('\n'),
  );
  return 0;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      reviewer: { type: 'string' },
      reserve: { type: 'string' },
      choices: { type: 'string' },
      keep: { type: 'string' },
      again: { type: 'boolean' },
      main: { type: 'string' },
      text: { type: 'string' },
      answer: { type: 'string' },
      command: { type: 'string' },
      error: { type: 'string', multiple: true },
      hooks: { type: 'string' },
      agents: { type: 'string' },
      live: { type: 'boolean' },
      'agent-test': { type: 'boolean' },
      'wait-for-login': { type: 'boolean' },
      'agent-mode': { type: 'string' },
      sandbox: { type: 'string' },
      use: { type: 'string' },
      from: { type: 'string' },
      image: { type: 'string' },
      setup: { type: 'string' },
      install: { type: 'string' },
      on: { type: 'string' },
      off: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  const [command, name] = positionals;
  if (values['wait-for-login'] && !values['agent-test']) throw new Error('Use --wait-for-login with --agent-test.');
  if (values['agent-test'] && !values.live) throw new Error('Use --agent-test with --live.');
  if (values.live && (command !== 'done' || name !== 'agent-sandbox'))
    throw new Error('Use --live with done agent-sandbox.');
  if (values['agent-mode'] !== undefined && (command !== 'done' || name !== 'consent')) {
    throw new Error('Use --agent-mode only with done consent.');
  }
  if (values.help || !['where', 'draft', 'start', 'status', 'done', 'decline', 'hooks', 'sandbox'].includes(command)) {
    console.log(HELP);
    return values.help ? 0 : 1;
  }
  if (command === 'hooks' && values.on === undefined && values.off === undefined) {
    console.log(hookList());
    return 0;
  }
  if (command === 'where' && values.use === undefined) {
    console.log(whereQuestion());
    return 0;
  }
  const repository = openRepository();
  if (command === 'where') {
    console.log(describe(chooseWhere(repository, values)));
    return 0;
  }
  if (command === 'draft') {
    console.log(describe(createDraft(repository, values.from)));
    return 0;
  }
  if (command === 'hooks') {
    return showChange(changeHooks(repository, values));
  }
  if (command === 'sandbox') {
    const chosen = changeSandbox(repository, values);
    console.log(
      `Sandbox: ${chosen}. Commit on a branch, and run node checks/check.mjs. flow.mjs status says if the sandbox has to be proven again.`,
    );
    return 0;
  }
  if (command === 'status') {
    return showStatus(repository);
  }
  const setup = command === 'start' ? start(repository, values) : await record(repository, command, name, values);
  console.log(`${describe(setup, brokenCopy(setup))}${keptNote(repository)}`);
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
