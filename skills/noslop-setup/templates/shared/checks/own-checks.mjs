import { statSync } from 'node:fs';
import { join } from 'node:path';
import { withCopyOf } from './code-copy.mjs';
import { run } from './process.mjs';
import { outputOf, problemAs } from './results.mjs';

const LAST_LINES = 40;
const NOT_FOUND =
  /is not recognized as an internal or external command|känns inte igen som ett internt|^[^\n]*python[^\n]*: No module named /im;
const NOT_FOUND_CODES = [126, 127, 9009];

const lastLines = (output) => output.trim().split('\n').slice(-LAST_LINES).join('\n');

const stampOf = (path) => {
  const found = statSync(path, { throwIfNoEntry: false });
  return found ? `${found.size} ${found.mtimeMs}` : 'missing';
};

function startIn(repository, settings, revision, command) {
  const files = repository.filesIn(revision);
  return withCopyOf(repository, revision, settings.alsoCopy, async (folder) => {
    const stamps = () => files.map((file) => stampOf(join(folder, file)));
    const before = stamps();
    const result = await run(command, [], { folder, shell: true, mostSeconds: settings.mostSeconds });
    const after = stamps();
    return { ...result, changed: files.filter((_, index) => before[index] !== after[index]) };
  });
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

export async function runOwnCheck({ repository, settings, base }, { name, command }) {
  const now = await startIn(repository, settings, 'HEAD', command);
  const common = { name, command, exitCode: now.exitCode, seconds: now.seconds, output: outputOf(now) };
  const withReason = (state, summary, text) => ({
    ...common,
    state,
    summary,
    findings: [problemAs(`${command} ${text} The last lines:\n${lastLines(common.output)}`)],
  });
  const reason = reasonToStop(now, base);
  if (reason) {
    return withReason('failed', ...reason);
  }
  if (now.exitCode === 0) {
    return { ...common, state: 'passed', summary: 'exit code 0', findings: [] };
  }
  const before = await startIn(repository, settings, base, command);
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
