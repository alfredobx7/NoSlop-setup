import { access } from 'node:fs/promises';
import { giveAttemptBack } from './attempts.mjs';
import { writeLogLine } from './log-line.mjs';
import { asStop, NotJudged } from './stop.mjs';

const secondsSince = (start) => Number(((performance.now() - start) / 1000).toFixed(3));

async function letSignalsArrive() {
  await access(process.execPath);
  await access(process.execPath);
}

async function runInOrder(steps, facts) {
  for (const { name, run } of steps) {
    const start = performance.now();
    facts.step = name;
    try {
      Object.assign(facts, await run(facts));
    } finally {
      facts.seconds[name] = secondsSince(start);
      await letSignalsArrive();
    }
    facts.signal.throwIfAborted();
  }
}

async function findOutcome(readTask, steps, facts) {
  try {
    readTask(facts);
    await runInOrder(steps, facts);
  } catch (error) {
    return facts.signal.aborted
      ? new NotJudged('Nothing was judged: the gatekeeper was stopped by hand. Run the command again.')
      : asStop(error);
  }
  return facts.approval;
}

export async function runSteps(repository, readTask, steps) {
  const interrupted = new AbortController();
  for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(name, () => interrupted.abort());
  }
  const line = { task: null, attempt: null, commit: null, started: new Date().toISOString(), step: null, seconds: {} };
  const facts = { ...line, repository, signal: interrupted.signal };
  const outcome = writeLogLine(facts, await findOutcome(readTask, steps, facts));
  if (outcome.result === 'approved') {
    return outcome;
  }
  if (outcome instanceof NotJudged && facts.attempt) {
    giveAttemptBack(facts);
  }
  throw outcome;
}
