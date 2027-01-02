import { createDraft } from './flow/draft.mjs';
import { parseArgs } from 'node:util';
import { Repository } from '../templates/shared/checks/git.mjs';
import { withPerson } from '../templates/shared/checks/gatekeeper/approve-files.mjs';
import { doFixedStep } from './early-lock/fixed-steps.mjs';
import {
  demandLock,
  demandMainFolder,
  demandPersonAfterOpening,
  lockAgents,
  lockNote,
  openWhenReady,
  projectOf,
  endLockAsUser,
  WITHOUT_LOCK,
} from './early-lock/early-lock.mjs';
import { closeWriting, openAsUser } from './early-lock/opening.mjs';
import { changeHooks } from './flow/change-hooks.mjs';
import { readStarted, record, start } from './flow/change.mjs';
import { changeSandbox } from './flow/change-sandbox.mjs';
import { describe } from './flow/describe.mjs';
import { hookList, risksOf } from './flow/hook-choice.mjs';
import { firstBroken } from './flow/proofs.mjs';
import { readOrForget } from './flow/record.mjs';
import { nextStep } from './flow/steps.mjs';
import { brokenPlace, chooseWhere, whereQuestion } from './flow/where.mjs';
import { goWithoutHooks } from './project-side/without-hooks.mjs';
import { placeInUse, whereItIs } from './project-side/project-side.mjs';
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
  try-lock                           Must be refused. That shows that the agent in chat is locked.
  unlock                             Lets the agent write code for 30 minutes, and nothing else. Every check still holds.
                                     Only the user can run it, in an own terminal.
  lock                               Closes it at once. What was written stays.
  remove-lock                        Takes the lock away, to stop a setup or to go on without an agent that is guarded.
                                     Only the user can run it, in an own terminal.
  without-hooks --answer "<words>"    The user keeps the project's own git hooks, and goes on without the guard there.
  do <branch, hooks, commit --text "<message>", check or reviewer --reviewer <name> --agents <claude or codex>>
                                     The fixed steps that the locked agent may run.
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
               --sandbox <docker, podman or none> --answer "<words>"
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
  const place = readOrForget(repository) ? null : placeInUse(repository);
  if (place) {
    console.log(whereItIs(place));
    return 1;
  }
  openWhenReady(repository);
  const setup = readStarted(repository);
  const isFinished = nextStep(setup) === null;
  const broken = isFinished ? (firstBroken(repository, setup, { isFinished }) ?? brokenPlace(setup)) : null;
  console.log(`${describe(setup, broken)}${keptNote(repository)}${lockNote(repository)}`);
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

function locksFor(repository, command, setup) {
  if (!setup.draft) return { copy: setup.copy, waitsForProject: true };
  const hasBoth = command === 'draft' && !placeInUse(repository) && readOrForget(repository)?.where?.use === 'both';
  return { copy: setup.draft.folder, waitsForProject: hasBoth };
}

function begin(repository, command, startSetup) {
  demandMainFolder(repository);
  const setup = startSetup();
  console.log(`${describe(setup, brokenPlace(setup))}${keptNote(repository)}`);
  console.log(`\n${lockAgents(repository, locksFor(repository, command, setup), setup)}`);
  return 0;
}

const LOCK_IS_OFF =
  'The lock is NOT on, because this command was not refused. Ask the user to close this chat and start a new one in the same folder. In Codex the user approves the hooks with /hooks first. Then run this again.';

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
  if (values.live && (command !== 'done' || !['sandboxes', 'agent-sandbox'].includes(name)))
    throw new Error('Use --live with done sandboxes or done agent-sandbox.');
  if (values['agent-mode'] !== undefined && (command !== 'done' || name !== 'consent')) {
    throw new Error('Use --agent-mode only with done consent.');
  }
  if (
    values.help ||
    ![
      'where',
      'draft',
      'start',
      'status',
      'do',
      'try-lock',
      'unlock',
      'lock',
      'remove-lock',
      'without-hooks',
      'done',
      'decline',
      'hooks',
      'sandbox',
    ].includes(command)
  ) {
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
    if (values.use === 'shared') demandPersonAfterOpening(repository);
    return begin(repository, command, () => chooseWhere(repository, values));
  }
  if (command === 'try-lock') {
    console.log(`${LOCK_IS_OFF}\n${WITHOUT_LOCK}`);
    return 1;
  }
  if (command === 'unlock') {
    console.log(await withPerson((person) => openAsUser(repository, person)));
    return 0;
  }
  if (command === 'lock') {
    console.log(closeWriting(repository));
    return 0;
  }
  if (command === 'remove-lock') {
    console.log(await withPerson((person) => endLockAsUser(repository, person)));
    return 0;
  }
  if (command === 'without-hooks') {
    demandLock(repository);
    console.log(goWithoutHooks(projectOf(repository), values));
    return 0;
  }
  if (command === 'do') {
    demandLock(repository);
    console.log(doFixedStep(repository, name, values));
    return 0;
  }
  if (command === 'draft') {
    return begin(repository, command, () => createDraft(repository, { from: values.from }));
  }
  if (command === 'hooks') {
    demandLock(repository);
    return showChange(changeHooks(repository, values));
  }
  if (command === 'sandbox') {
    demandLock(repository);
    const chosen = changeSandbox(repository, values);
    console.log(
      `Sandbox: ${chosen}. Commit on a branch, and run node checks/check.mjs. flow.mjs status says if the sandbox has to be proven again.`,
    );
    return 0;
  }
  if (command === 'status') {
    return showStatus(repository);
  }
  if (command === 'start') {
    const place = placeInUse(repository);
    if (place) throw new Error(whereItIs(place));
    return begin(repository, command, () => start(repository, values));
  }
  const setup = await record(repository, command, name, values);
  console.log(`${describe(setup, brokenPlace(setup))}${keptNote(repository)}${lockNote(repository)}`);
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
