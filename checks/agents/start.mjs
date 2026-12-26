import { sbx } from './sandbox.mjs';
import { Stop, withoutControlCharacters } from './stop.mjs';

const EXTRA_SECONDS = 60;
const TIME_LIMIT_CODES = [124, 137];
const NOT_STARTED = 125;

function agentCommand(agent, { limit, model }) {
  const chosenModel = model ? ['--model', model] : [];
  if (agent === 'codex') {
    return ['codex', 'exec', '--dangerously-bypass-approvals-and-sandbox', ...chosenModel, '-'];
  }
  return ['claude', '-p', '--dangerously-skip-permissions', '--max-budget-usd', limit, ...chosenModel];
}

function checkLimit(agent, limit) {
  if (agent === 'claude' && limit === undefined) {
    throw new Stop('Say the most that the agent may use: --limit <number>, such as --limit 2.');
  }
  if (agent === 'codex' && limit !== undefined) {
    throw new Stop('Codex has no --limit. Leave it out and use --minutes to stop it in time.');
  }
}

function whyItFailed({ exitCode, startError, isTooSlow }) {
  if (isTooSlow || TIME_LIMIT_CODES.includes(exitCode)) {
    return 'The agent was stopped by the time limit. Give a smaller task or more --minutes.';
  }
  if (startError || exitCode === NOT_STARTED) {
    return 'sbx could not start the agent. Look at the sandbox with `sbx ls`.';
  }
  return exitCode === 0 ? null : `The agent stopped with exit code ${exitCode}.`;
}

export async function startAgent({ name, agent, folder }, { task, limit, seconds, model }) {
  checkLimit(agent, limit);
  if (agent === 'codex') {
    console.log('Codex in a sandbox is not tried by us yet.');
  }
  const inTime = ['timeout', '--kill-after=30', String(seconds)];
  const args = ['exec', '-i', '-w', folder, name, ...inTime, ...agentCommand(agent, { limit, model })];
  const result = await sbx(args, { mostSeconds: seconds + EXTRA_SECONDS, input: task });
  process.stdout.write(withoutControlCharacters(result.stdout));
  process.stderr.write(withoutControlCharacters(result.stderr));
  console.log(
    `\nGet the work with \`git fetch sandbox-${name}\`. It is not checked yet: never run it directly on the computer.`,
  );
  const problem = whyItFailed(result);
  if (problem) {
    console.error(problem);
  }
  return problem ? 1 : 0;
}
