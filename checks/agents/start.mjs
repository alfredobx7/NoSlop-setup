import { sbx } from './sandbox.mjs';
import { Stop, withoutControlCharacters } from './stop.mjs';

const EXTRA_SECONDS = 60;
const TIME_LIMIT_CODES = [124, 137];
const NOT_STARTED = 125;

const CAN_DO_EVERYTHING = {
  claude: ['--dangerously-skip-permissions'],
  codex: ['--dangerously-bypass-approvals-and-sandbox'],
};
const CAN_ONLY_READ = {
  claude: ['--safe-mode', '--strict-mcp-config', '--no-session-persistence', '--tools', 'Read,Grep,Glob'],
  codex: ['--sandbox', 'read-only', '--ephemeral', '--skip-git-repo-check'],
};

function agentCommand(agent, { limit, model, canOnlyRead = false }) {
  const permissions = (canOnlyRead ? CAN_ONLY_READ : CAN_DO_EVERYTHING)[agent];
  const chosenModel = model ? ['--model', model] : [];
  if (agent === 'codex') {
    return ['codex', 'exec', ...permissions, ...chosenModel, '-'];
  }
  return ['claude', '-p', ...permissions, '--max-budget-usd', limit, ...chosenModel];
}

function checkLimit(agent, limit) {
  if (agent === 'claude' && limit === undefined) {
    throw new Stop('Say the most that the agent may use: --limit <number>, such as --limit 2.');
  }
  if (agent === 'codex' && limit !== undefined) {
    throw new Stop('Codex has no --limit. Leave it out and use --minutes to stop it in time.');
  }
}

export function whyItFailed({ exitCode, startError, isTooSlow }) {
  if (isTooSlow || TIME_LIMIT_CODES.includes(exitCode)) {
    return 'The agent was stopped by the time limit. Give a smaller task or more minutes.';
  }
  if (startError || exitCode === NOT_STARTED) {
    return 'sbx could not start the agent. Look at the sandbox with `sbx ls`.';
  }
  return exitCode === 0 ? null : `The agent stopped with exit code ${exitCode}.`;
}

export function runAgent({ name, agent, folder }, work) {
  const { task, seconds, signal = null } = work;
  const inTime = ['timeout', '--kill-after=30', String(seconds)];
  const args = ['exec', '-i', '-w', folder, name, ...inTime, ...agentCommand(agent, work)];
  return sbx(args, { mostSeconds: seconds + EXTRA_SECONDS, input: task, signal });
}

export async function startAgent(sandbox, work) {
  const { name, agent } = sandbox;
  checkLimit(agent, work.limit);
  if (agent === 'codex') {
    console.log('Codex in a sandbox is not tried by us yet.');
  }
  const result = await runAgent(sandbox, work);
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
