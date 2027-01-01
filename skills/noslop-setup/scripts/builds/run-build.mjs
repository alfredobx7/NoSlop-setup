import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { activeBase } from '../../templates/shared/checks/agents/activation.mjs';
import { sbx } from '../../templates/shared/checks/agents/sandbox.mjs';
import { whyItFailed } from '../../templates/shared/checks/agents/start.mjs';
import { fetchBase, fetchFromSandbox } from '../../templates/shared/checks/gatekeeper/fetch.mjs';
import { readLock } from '../../templates/shared/checks/gatekeeper/lock-file.mjs';
import { Repository } from '../../templates/shared/checks/git.mjs';
import { comparedBranch } from '../flow/continue-task.mjs';
import { callScript } from './call-script.mjs';
import { runChain } from './chain.mjs';
import { isFinished } from './describe.mjs';
import { startPrograms } from './programs.mjs';
import { putFirstInQueue, waitingTasks } from './queue.mjs';
import { readBuild, saveBuild } from './records.mjs';
import { startInBackground } from './run-in-background.mjs';
import { startNext } from './start.mjs';
import { stepsFor } from './steps.mjs';
import { claimTurn, whoseTurn } from './turn.mjs';

const repository = new Repository(process.cwd());
const { folder } = repository;
const SCRIPTS = {
  work: fileURLToPath(new URL('../work.mjs', import.meta.url)),
  lock: join(folder, 'checks', 'gatekeeper', 'lock.mjs'),
  judge: join(folder, 'checks', 'gatekeeper', 'judge.mjs'),
};

const SECONDS_TO_TURN_OFF = 120;

const factsOf = ({ name }) => ({ repository, task: name, signal: new AbortController().signal });

function isLocked({ name, box }) {
  try {
    const { sandbox, branch } = readLock(repository, name);
    return sandbox === box && branch === name;
  } catch {
    return false;
  }
}

async function changedFiles(build) {
  const facts = factsOf(build);
  const commit = await fetchFromSandbox(facts, { sandbox: build.box, branch: build.name }, 'tests');
  const { mainCommit, settings } = fetchBase(facts);
  const start = repository.git('merge-base', mainCommit, commit);
  const names = repository.git('diff', '--name-only', '--no-renames', '-z', start, commit);
  const tests = new RegExp(settings.testFiles);
  return { files: names.split('\0').filter(Boolean), isTest: (file) => tests.test(file) };
}

function realSteps() {
  const isPrivate = activeBase(repository, true) !== null;
  const mainNow = () => repository.commitOf(isPrivate ? 'HEAD' : 'refs/remotes/origin/main');
  return stepsFor({
    call: (script, args, onLine) => callScript(SCRIPTS[script], args, { folder, onLine }),
    isPrivate,
    updateMain: () => isPrivate || repository.git('fetch', '--quiet', 'origin'),
    comparedBranch: () => comparedBranch(repository, mainNow()),
    isLocked,
    changedFiles,
  });
}

const startWaiting = () => startNext(repository, (next) => startInBackground(repository, next));

async function tellWhoHasTheTurn(name) {
  const build = readBuild(repository, name);
  const putBack = (problem) => {
    saveBuild(repository, { ...build, starts: build.starts - 1, problem });
    putFirstInQueue(repository, build);
  };
  try {
    const other = await whoseTurn(repository);
    if (other === name) return;
    putBack(`The task ${other ?? 'before this one'} had the turn. This one waits, and starts by itself.`);
    await startWaiting();
  } catch (error) {
    putBack(error.message);
  }
}

async function goOnWithQueue(name) {
  if (waitingTasks(repository).length === 0) return;
  const build = readBuild(repository, name);
  if (isFinished(build)) {
    await startWaiting();
    return;
  }
  const problem = `${build.problem ?? 'The work was interrupted.'}\nThe queue is paused, because the next task would probably meet the same problem. Nothing is lost. Call build with the name ${name} to go on.`;
  saveBuild(repository, { ...build, problem });
  putFirstInQueue(repository, build);
}

async function turnOffSandbox({ box }) {
  if (!box) return undefined;
  const isStillOn = whyItFailed(await sbx(['stop', box], { mostSeconds: SECONDS_TO_TURN_OFF })) !== null;
  return isStillOn
    ? `The sandbox could not be turned off at the end of the work. If "sbx ls" shows that it runs, use: sbx stop ${box}`
    : undefined;
}

async function turnOff(stopPrograms) {
  const build = readBuild(repository, name);
  const notes = [await turnOffSandbox(build), await stopPrograms()].filter(Boolean);
  saveBuild(repository, { ...build, ended: Date.now(), note: notes.join('\n') || undefined });
}

const name = process.argv[2];
const release = await claimTurn(repository, name);
if (release) {
  const save = (build) => saveBuild(repository, build);
  let stopPrograms = async () => undefined;
  try {
    const { attempts, settings } = fetchBase(factsOf({ name }));
    if (settings.sandbox) stopPrograms = await startPrograms(settings.sandbox.program);
    await runChain(readBuild(repository, name), realSteps(), { save, mostTries: attempts });
  } catch (error) {
    save({ ...readBuild(repository, name), problem: error.message });
  } finally {
    await turnOff(stopPrograms);
    await release();
  }
  await goOnWithQueue(name);
} else {
  await tellWhoHasTheTurn(name);
}
