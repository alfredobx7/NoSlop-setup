import { withCopyOf } from './code-copy.mjs';
import { copyFiles } from './files.mjs';
import { outputOf, plural, problemAs, skipped, stopped } from './results.mjs';
import { withCommands } from './sandbox/commands.mjs';

const NAME = 'New tests prove the change';
const FILE_IS_MISSING =
  /ERR_MODULE_NOT_FOUND|Cannot find (module|package)|ModuleNotFoundError|does not provide an export|cannot import name/;

const provesNothing = ({ isTooSlow, exitCode }) => isTooSlow || exitCode === 0;

function judge(program, before, now) {
  const failedStart = now?.startError ?? before.startError;
  if (failedStart) {
    return `The test could not run: ${program} could not start (${failedStart.code}). Correct "tests.file" in checks/settings.json. Give a program that starts without a shell, such as ["node", "node_modules/vitest/vitest.mjs", "run"].`;
  }
  if (now?.isTooSlow || before.isTooSlow) {
    return `The test did not finish ${now?.isTooSlow ? 'when it ran on its own' : 'on the old code'}, so it was stopped. Make it fail instead of waiting forever, for example with a time limit in the test.`;
  }
  if (now && now.exitCode !== 0) {
    return 'This test fails when it runs on its own, so it proves nothing. Make it pass alone.';
  }
  return before.exitCode === 0
    ? 'This test passes without the change, so it proves nothing. Make it check what the change does.'
    : null;
}

const outputWith = (title, result) =>
  `${title} (exit code ${result.exitCode}, ${Math.round(result.seconds)} s):\n${outputOf(result)}`;

async function timed(work) {
  const started = performance.now();
  const result = await work();
  return { result, seconds: (performance.now() - started) / 1000 };
}

async function runTestFiles(settings, commands, files) {
  const results = new Map();
  const waiting = [...files];
  const runNext = async () => {
    while (waiting.length > 0) {
      const file = waiting.shift();
      results.set(file, await commands.runProgram([...settings.tests.file, file]));
    }
  };
  await Promise.all(Array.from({ length: settings.tests.atOnce }, runNext));
  return results;
}

async function runOnOldCode({ repository, settings, folder, base }, files) {
  const packagesFrom = { folder, files: repository.filesIn('HEAD') };
  const onBase = { files: repository.filesIn(base), packagesFrom, mainFolder: repository.mainFolder };
  return withCopyOf(repository, base, settings.alsoCopy, (oldFolder) =>
    withCommands(settings, { folder: oldFolder, ...onBase }, async (commands) => {
      const build = settings.build ? await commands.run(settings.build) : null;
      copyFiles(folder, oldFolder, files);
      await commands.send(files);
      return { build, old: await runTestFiles(settings, commands, files) };
    }),
  );
}

function resultOf({ settings }, files, { build, old }, now, seconds) {
  const proofs = files.map((file) => {
    const before = old.get(file);
    const after = now.get(file);
    return {
      file,
      problem: judge(settings.tests.file[0], before, after),
      secondsNow: after?.seconds,
      secondsBefore: before.seconds,
      command: before.command,
      onlyMissing: FILE_IS_MISSING.test(outputOf(before)),
      output: [
        file,
        ...(after ? [outputWith('With the change', after)] : []),
        outputWith('Without the change', before),
      ].join('\n'),
    };
  });
  const oldBuildFailed = build !== null && build.exitCode !== 0;
  const weak = proofs.filter(({ problem }) => problem);
  const onlyMissing = proofs.filter((proof) => !proof.problem && proof.onlyMissing).length;
  const summary = `${proofs.length - weak.length} of ${plural(proofs.length, 'test file')} failed without the change${onlyMissing > 0 ? `, ${onlyMissing} only because something did not exist yet` : ''}`;
  return {
    proofs: proofs.map(({ file, problem, secondsNow, secondsBefore }) => ({
      file,
      problem,
      secondsNow,
      secondsBefore,
    })),
    name: NAME,
    command: proofs.map((proof) => proof.command).join('\n'),
    state: weak.length > 0 ? 'failed' : oldBuildFailed ? 'warned' : 'passed',
    summary: oldBuildFailed ? `${summary}, but the old code could not be built, so this proves little` : summary,
    seconds,
    exitCode: weak.length > 0 ? 1 : 0,
    findings: weak.map(({ file, problem }) => problemAs(problem, file)),
    output: proofs.map(({ output }) => output).join('\n\n'),
  };
}

export async function startProof(context, changes, noNewTest) {
  const { settings, base } = context;
  const command = [...settings.tests.file, '<file>'].join(' ');
  const touched = changes.filter(({ onlyMoved }) => !onlyMoved);
  const isNewCode = ({ status, from, file, onlyMoved }) =>
    status !== 'D' && settings.isCode(file) && (!onlyMoved || !settings.isCode(from));
  const code = changes.filter(isNewCode);
  const tests = touched.filter(({ status, file }) => status !== 'D' && settings.isTest(file)).map(({ file }) => file);
  if (code.length === 0) {
    return skipped(NAME, command, 'no code is new or changed');
  }
  if (noNewTest) {
    return { ...skipped(NAME, command, `no new test: ${noNewTest}`), state: 'warned' };
  }
  if (tests.length === 0) {
    return stopped(
      NAME,
      command,
      'the code has changed but no test has',
      'There is no test for this change. Write a test that fails without it. If the behavior is the same as before, run the check with --no-new-test "<reason>".',
    );
  }
  if (!base) {
    return skipped(NAME, command, 'there is no older code to compare with');
  }
  const before = await timed(() => runOnOldCode(context, tests));
  if ([...before.result.old.values()].some(provesNothing)) {
    return resultOf(context, tests, before.result, new Map(), before.seconds);
  }
  const finish = async () => {
    const now = await timed(() => runTestFiles(settings, context.commands, tests));
    return resultOf(context, tests, before.result, now.result, before.seconds + now.seconds);
  };
  return { ...skipped(NAME, command, 'waits for all the tests'), state: 'waiting', finish };
}

export async function checkProof(context, changes, noNewTest) {
  const proof = await startProof(context, changes, noNewTest);
  return 'finish' in proof ? proof.finish() : proof;
}
