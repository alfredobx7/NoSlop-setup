import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { codePrompt, testsPrompt } from './prompts.mjs';

const MINUTES = '30';
const MOST_DOLLARS = '2';
const BOX = /^Private task: (noslop-[0-9a-f-]{36})\./;
const NO_VERDICT = 2;
const WAITS_FOR_USER = 3;

async function withTaskFile(text, work) {
  const folder = mkdtempSync(join(tmpdir(), 'noslop-build-'));
  try {
    const file = join(folder, 'task.txt');
    writeFileSync(file, text);
    return await work(file);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function demandGreen({ exitCode, output }) {
  if (exitCode !== 0) throw new Error(output);
  return output;
}

function letAgentWork(call, { agent, box }, text, save) {
  let isKnown = Boolean(box);
  const limit = agent === 'claude' ? ['--limit', MOST_DOLLARS] : [];
  const place = box ? ['--resume', box] : [];
  return withTaskFile(text, async (file) => {
    const args = ['--agent', agent, '--minutes', MINUTES, ...limit, ...place, '--task', file];
    const remember = (line) => {
      const [, made] = BOX.exec(line) ?? [];
      if (!made || isKnown) return;
      isKnown = true;
      save({ box: made });
    };
    return demandGreen(await call('work', args, remember));
  });
}

function problemWithTests({ files, isTest }) {
  if (files.length === 0) return 'There is no test on the branch. Write the tests and commit them.';
  const others = files.filter((file) => !isTest(file));
  return others.length > 0
    ? `Only tests may be in this commit. Take these files out of it: ${others.join(', ')}`
    : null;
}

export function stepsFor({ call, isPrivate, updateMain, comparedBranch, isLocked, changedFiles, handOver, collect }) {
  return {
    collect(build, save) {
      updateMain({ isNewTask: true });
      return collect(build, save);
    },
    async tests(build, save) {
      if (!build.box) updateMain({ isNewTask: true });
      await letAgentWork(call, build, testsPrompt(build), save);
      return { state: 'lock' };
    },
    async lock(build) {
      const locked = { state: 'code' };
      if (isLocked(build)) return locked;
      const changed = await changedFiles(build);
      const problem = problemWithTests(changed);
      if (problem) return { again: 'tests', advice: problem };
      const tests = changed.files.flatMap((file) => ['--tests', file]);
      const { exitCode, output } = await call('lock', [build.name, '--from', `${build.box}/${build.name}`, ...tests]);
      if (exitCode === 1) return { again: 'tests', advice: output };
      demandGreen({ exitCode, output });
      return locked;
    },
    async code(build, save) {
      updateMain({ isNewTask: false });
      await letAgentWork(call, build, codePrompt({ ...build, base: comparedBranch() }), save);
      return { state: 'judge' };
    },
    async judge({ name, task }, save) {
      const end = isPrivate ? '--local' : '--publish';
      const { exitCode, output } = await withTaskFile(task, (file) => call('judge', [name, end, '--asked', file]));
      if (exitCode === 0) return { state: isPrivate ? 'handOver' : 'done', result: output };
      if (exitCode === WAITS_FOR_USER) save({ waitsForUser: true });
      if ([NO_VERDICT, WAITS_FOR_USER].includes(exitCode) || exitCode === null) throw new Error(output);
      return { again: 'code', advice: output };
    },
    handOver: ({ name }) => handOver(name),
  };
}
