import { homedir } from 'node:os';
import { sbx } from '../../templates/shared/checks/agents/sandbox.mjs';
import { programOutside } from '../../templates/shared/checks/installed-programs.mjs';
import { run as runProgram } from '../../templates/shared/checks/process.mjs';
import { outputOf } from '../../templates/shared/checks/results.mjs';

const SECONDS_TO_ANSWER = 60;
const SECONDS_TO_START = 300;
const TURN = { docker: 'desktop', podman: 'machine' };

const runOutside = (program, args, mostSeconds) =>
  runProgram(programOutside(program), args, { folder: homedir(), mostSeconds });
const listWithSbx = () => sbx(['ls', '--json'], { mostSeconds: SECONDS_TO_ANSWER });

const isGood = ({ exitCode }) => exitCode === 0;

export async function startTests(program, run = runOutside) {
  const isOn = async () => isGood(await run(program, ['info'], SECONDS_TO_ANSWER));
  if (await isOn()) return async () => undefined;
  const started = await run(program, [TURN[program], 'start'], SECONDS_TO_START);
  if (!(await isOn())) {
    throw new Error(
      `${program} is not running and could not be started, so nothing ran. Start it, and call the same tool again. For build, give only the same name.\n${outputOf(started)}`,
    );
  }
  return async () => {
    const running = await run(program, ['ps', '--quiet'], SECONDS_TO_ANSWER);
    const isFree = isGood(running) && running.stdout.trim() === '';
    if (isFree && isGood(await run(program, [TURN[program], 'stop'], SECONDS_TO_START))) return undefined;
    return `${program} was started for this work and is still on. When nothing else needs it, use: ${program} ${TURN[program]} stop`;
  };
}

export async function startPrograms(program, { run = runOutside, listSandboxes = listWithSbx } = {}) {
  const stop = await startTests(program, run);
  const sandboxes = await listSandboxes();
  if (isGood(sandboxes)) return stop;
  await stop();
  throw new Error(
    `Docker Sandboxes does not answer, so no agent was started. Run sbx ls in a terminal, and sbx login if it asks for that. Then call build again with only the same name.\n${outputOf(sandboxes)}`,
  );
}
