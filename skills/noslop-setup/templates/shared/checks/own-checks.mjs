import { withCopyOf } from './code-copy.mjs';
import { outputOf, problemAs } from './results.mjs';
import { withCommands } from './sandbox/commands.mjs';

const LAST_LINES = 40;
const NOT_FOUND =
  /is not recognized as an internal or external command|känns inte igen som ett internt|^[^\n]*python[^\n]*: No module named /im;
const NOT_FOUND_CODES = [126, 127, 9009];

const lastLines = (output) => output.trim().split('\n').slice(-LAST_LINES).join('\n');

function startIn({ repository, settings, folder: newest }, revision, command) {
  const files = repository.filesIn(revision);
  const packagesFrom = revision === 'HEAD' ? undefined : { folder: newest, files: repository.filesIn('HEAD') };
  return withCopyOf(repository, revision, settings.alsoCopy, (folder) =>
    withCommands(settings, { folder, files, packagesFrom, mainFolder: repository.mainFolder }, async (commands) => {
      const before = await commands.stamps(files);
      const result = await commands.run(command);
      const after = await commands.stamps(files);
      return { ...result, changed: files.filter((_, index) => before[index] !== after[index]) };
    }),
  );
}

function reasonToStop(now, base) {
  if (now.changed.length > 0) {
    return [
      'changed files',
      `changed ${now.changed.slice(0, 5).join(', ')}. A check may only read. Use the command without --fix or --write.`,
    ];
  }
  if (now.isTooSlow) {
    return ['did not finish', 'did not finish in time.'];
  }
  if (NOT_FOUND_CODES.includes(now.exitCode) || (now.exitCode !== 0 && NOT_FOUND.test(outputOf(now)))) {
    return ['could not run', 'could not run, because a program or module is missing.'];
  }
  return now.exitCode !== 0 && !base ? [`exit code ${now.exitCode}`, 'stopped.'] : null;
}

export async function runOwnCheck(context, { name, command }) {
  const now = await startIn(context, 'HEAD', command);
  const common = { name, command, exitCode: now.exitCode, seconds: now.seconds, output: outputOf(now) };
  const withReason = (state, summary, text) => ({
    ...common,
    state,
    summary,
    findings: [problemAs(`${command} ${text} The last lines:\n${lastLines(common.output)}`)],
  });
  const reason = reasonToStop(now, context.base);
  if (reason) {
    return withReason('failed', ...reason);
  }
  if (now.exitCode === 0) {
    return { ...common, state: 'passed', summary: 'exit code 0', findings: [] };
  }
  const before = await startIn(context, context.base, command);
  common.seconds += before.seconds;
  return before.exitCode === 0
    ? withReason(
        'failed',
        `exit code ${now.exitCode}, and it passed before this change`,
        'passed before this change and stops now.',
      )
    : withReason(
        'warned',
        'already stopped before this change',
        'also stops without this change, so it cannot say if something new is wrong. Read its output.',
      );
}
