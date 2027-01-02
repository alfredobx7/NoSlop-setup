import { stripVTControlCharacters } from 'node:util';
import { warningForGitHooks } from './hooks/git-hooks-on.mjs';
import { checkCode } from './code-checks.mjs';
import { withCopyOf } from './code-copy.mjs';
import { thingsToLookAt } from './look-at.mjs';
import { isTextForGatekeeper } from './only-text/only-text.mjs';
import { runOwnCheck } from './own-checks.mjs';
import { hasNothingToRun } from './nothing-to-run.mjs';
import { startProof } from './proof.mjs';
import { outputOf, problemAs, skipped } from './results.mjs';
import { filesIn, testsIn } from './run-details.mjs';
import { withCommands } from './sandbox/commands.mjs';
import { toolTitle } from './tools.mjs';
import { unusedRules } from './unused-rules.mjs';

const LAST_LINES = 40;
const MOST_FAILURES = 15;
const FAILURE = /^\s*(not ok\b|✖|✗|×|FAIL(ED)?\b|--- FAIL)/;
const ONLY_IN_YOUR_FOLDER =
  'The check runs on a copy of the commit. If it needs a file that is not in git, name the file in "alsoCopy" in checks/settings.json.';

function importantLines(output) {
  const lines = output.trim().split('\n');
  const failures = lines
    .slice(0, -LAST_LINES)
    .filter((line) => FAILURE.test(stripVTControlCharacters(line)))
    .slice(0, MOST_FAILURES);
  return [
    ...(failures.length > 0 ? ['Lines that look like failures:', ...failures] : []),
    'The last lines:',
    ...lines.slice(-LAST_LINES),
  ].join('\n');
}

async function checkCommand(name, command, commands, { mostMinutes }) {
  const result = await commands.run(command);
  const output = outputOf(result);
  const common = { name, command, seconds: result.seconds, exitCode: result.exitCode, output };
  if (result.isTooSlow) {
    return {
      ...common,
      state: 'failed',
      summary: 'did not finish',
      findings: [
        problemAs(
          `${command} did not finish in ${mostMinutes} minutes, so it was stopped. Look for a test that waits for something that never happens, or a program that was started and left running. If it really needs more time, change "mostMinutes" in checks/settings.json.\n${importantLines(output)}`,
        ),
      ],
    };
  }
  return result.exitCode === 0
    ? { ...common, state: 'passed', summary: 'exit code 0', findings: [] }
    : {
        ...common,
        state: 'failed',
        summary: `exit code ${result.exitCode}`,
        findings: [problemAs(`${command} failed. ${ONLY_IN_YOUR_FOLDER}\n${importantLines(output)}`)],
      };
}

const PROOF = 'New tests prove the change';
const NEEDS_CODE = ['Build', 'Tests'];

const planned = (name, command, state) => ({
  ...skipped(name, command, state === 'running' ? 'started' : 'has not started'),
  state,
});

const hasFailed = (checks) => checks.some(({ state }) => state === 'failed');

async function finishProof(checks, onProgress) {
  const place = checks.findIndex(({ finish }) => finish);
  if (place === -1) {
    return checks;
  }
  const { name, command, finish } = checks[place];
  if (hasFailed(checks)) {
    return checks.with(place, skipped(name, command, 'was not finished, because the tests stopped'));
  }
  onProgress(checks.with(place, planned(name, command, 'running')));
  return checks.with(place, await finish());
}

async function runInOrder(context, changes, noNewTest, onProgress) {
  const { settings, commands } = context;
  const slow = [
    ...(settings.build
      ? [['Build', settings.build, () => checkCommand('Build', settings.build, commands, settings)]]
      : []),
    ...settings.ownChecks.map((check) => [check.name, check.command, () => runOwnCheck(context, check)]),
    [PROOF, settings.tests.file.join(' '), () => startProof(context, changes, noNewTest)],
    ['Tests', settings.tests.all, () => checkCommand('Tests', settings.tests.all, commands, settings)],
  ];
  const waiting = slow.map(([name, command]) => planned(name, command, 'waiting'));
  onProgress([...settings.tools.map((name) => planned(toolTitle(name), toolTitle(name), 'running')), ...waiting]);
  const checks = await checkCode(context);
  const isText = isTextForGatekeeper(context.repository, context.base, 'HEAD');
  const isEmpty = hasNothingToRun(settings, context.files);
  const ownNames = settings.ownChecks.map(({ name }) => name);
  for (const [index, [name, command, start]] of slow.entries()) {
    if (isText && !ownNames.includes(name)) {
      checks.push(skipped(name, command, 'did not run, because only ordinary text is changed'));
      continue;
    }
    if (isEmpty && NEEDS_CODE.includes(name)) {
      checks.push(skipped(name, command, 'did not run, because the project has no code yet'));
      continue;
    }
    onProgress([...checks, planned(name, command, 'running'), ...waiting.slice(index + 1)]);
    checks.push(
      hasFailed(checks) ? skipped(name, command, 'did not run, because an earlier check stopped') : await start(),
    );
  }
  return finishProof(checks, onProgress);
}

export async function runChecks(repository, settings, { mode, noNewTest, onProgress }) {
  const includeUncommitted = mode === 'fast';
  const { base, note } = repository.findBase(settings.base, 'HEAD', { includeUncommitted });
  const changes = repository.changesSince(base, { includeUncommitted });
  const revision = mode === 'full' ? 'HEAD' : repository.tree;
  const project = {
    files: revision ? repository.filesIn(revision) : repository.filesNow(),
    mainFolder: repository.mainFolder,
    inOwnCopy: (work) => withCopyOf(repository, 'HEAD', settings.alsoCopy, work),
    ...(revision ? {} : { alsoCopy: settings.alsoCopy }),
  };
  const checkIn = (folder) =>
    withCommands(settings, { ...project, folder }, (commands) => {
      const context = { repository, settings, base, mode, folder, files: project.files, changes, commands };
      return mode === 'full' ? runInOrder(context, changes, noNewTest, onProgress) : checkCode(context);
    });
  const checks = revision
    ? await withCopyOf(repository, revision, settings.alsoCopy, checkIn)
    : await checkIn(repository.folder);
  const warning = warningForGitHooks(repository);
  const lookAt = [
    ...(warning ? [warning] : []),
    ...(repository.tree ? unusedRules(repository, settings) : []),
    ...(includeUncommitted && settings.ownChecks.length > 0
      ? [
          `Not run here, only in the check before a push: ${settings.ownChecks.map(({ name }) => name).join(', ')}${settings.tools.length === 0 ? '. Nothing else is chosen, so this check looked at nothing' : ''}`,
        ]
      : []),
    ...(note ? [note] : []),
    ...(noNewTest ? [`No new test for this change. Reason given: ${noNewTest}`] : []),
    ...(settings.alsoCopy.length > 0
      ? [`These files are outside git and were copied in: ${settings.alsoCopy.join(', ')}`]
      : []),
    ...(base ? thingsToLookAt(repository, settings, base, changes) : []),
  ];
  return {
    checks,
    lookAt,
    base,
    files: filesIn(settings, changes),
    tests: includeUncommitted
      ? null
      : testsIn(repository, settings, changes, 'HEAD', checks.find(({ proofs }) => proofs)?.proofs),
    comparedWith: base ? `${settings.base} (${base.slice(0, 7)})` : 'nothing, this is the first code',
  };
}
