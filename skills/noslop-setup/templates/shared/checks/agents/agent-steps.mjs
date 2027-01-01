import { cleanLine } from '../gatekeeper/stop.mjs';

const MOST_STEPS = 15;
const MOST_CHARACTERS = 200;

function parse(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

const eventsIn = (stdout) => stdout.split('\n').map(parse).filter(Boolean);

function describe(part) {
  if (part?.type === 'text') return part.text;
  if (part?.type !== 'tool_use') return null;
  const { command, file_path: file, pattern } = part.input ?? {};
  const about = command ?? file ?? pattern;
  return about === undefined ? part.name : `${part.name}: ${about}`;
}

const stepsOfClaude = ({ stdout }) =>
  eventsIn(stdout)
    .filter(({ type }) => type === 'assistant')
    .flatMap(({ message }) => message?.content ?? [])
    .map(describe);

const stepsOfCodex = ({ stderr }) => stderr.split('\n');

export const lastStepsOf = (agent, result) =>
  (agent === 'claude' ? stepsOfClaude(result) : stepsOfCodex(result))
    .filter((step) => typeof step === 'string' && step.trim() !== '')
    .slice(-MOST_STEPS)
    .map((step) => cleanLine(step, step.length).replace(/\s+/g, ' ').trim().slice(0, MOST_CHARACTERS));

export function tellLastSteps(agent, result) {
  const steps = lastStepsOf(agent, result).map((step) => `- ${step}`);
  return steps.length > 0 ? ['The last steps of the agent:', ...steps] : [];
}

export function answerOf(agent, { stdout }) {
  if (agent !== 'claude') return stdout;
  return eventsIn(stdout).findLast(({ type }) => type === 'result')?.result ?? stdout;
}
