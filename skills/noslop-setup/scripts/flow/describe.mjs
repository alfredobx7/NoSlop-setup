import { hookList, risksOf } from './hook-choice.mjs';
import { NO_SANDBOX, SANDBOX_RISK, sandboxList } from '../sandbox-choice.mjs';
import { chosenHooks, chosenSandbox, keepsItsOwnTools, nextStep, PATHS, stepNamed, stepsFor } from './steps.mjs';

const READY = 'Every step is done. The environment is ready.';
const READY_WITH_OWN_TOOLS =
  'Every step is done. Nothing from NoSlop was added, so NoSlop does not stop a push to the main branch. The environment is ready with the tools it already had.';
const NOT_READY = 'The environment is NOT ready yet.';
const CONSENT =
  'done consent --hooks <names, all or none> --agents <claude, codex, all or none> --sandbox <docker, podman or none> --agent-mode <local, sandbox or gatekeeper>';
const WORDS = { answer: ' --answer "<the exact answer of the user>"', text: ' --text "<text>"' };

const usageOf = (name) => {
  if (name === 'agent-sandbox') return 'done agent-sandbox --live';
  const { asks } = stepNamed(name);
  if (name === 'consent') {
    return `${CONSENT}${WORDS.answer}`;
  }
  return `done ${name}${asks === 'command' ? ' --command "<command>"' : (WORDS[asks] ?? '')}`;
};

function lineOf(name, record) {
  const mark = record ? { done: 'x', declined: '-' }[record.state] : ' ';
  return `  [${mark}] ${name}${record?.words ? `: ${record.words}` : ''}`;
}

function endingOf(setup, broken) {
  const next = nextStep(setup);
  if (next) {
    return [
      `Next: ${next}`,
      stepNamed(next).todo,
      ...(next === 'consent' ? [hookList(), sandboxList()] : []),
      `Then: ${usageOf(next)}`,
      '',
      NOT_READY,
    ];
  }
  if (broken) {
    return [`${broken.name} no longer holds. ${broken.problem}`, '', NOT_READY];
  }
  if (keepsItsOwnTools(setup)) {
    return [READY_WITH_OWN_TOOLS];
  }
  const risks = [
    ...risksOf(chosenHooks(setup)),
    ...(chosenSandbox(setup) === NO_SANDBOX ? [`  sandbox: ${SANDBOX_RISK}`] : []),
  ];
  return risks.length === 0
    ? [READY]
    : [READY, 'The user said no to these. Say the risk once, and do not argue:', ...risks];
}

export const describe = (setup, broken = null) =>
  [
    `This is ${PATHS[setup.path].title}.`,
    ...stepsFor(setup).map((name) => lineOf(name, setup.records[name])),
    '',
    ...endingOf(setup, broken),
  ].join('\n');
