import { keepsItsOwnTools, nextStep, PATHS, stepNamed, stepsFor } from './steps.mjs';

const READY = 'Every step is done. The environment is ready.';
const READY_WITH_OWN_TOOLS =
  'Every step is done. Nothing from NoSlop was added, so NoSlop does not stop a push to the main branch. The environment is ready with the tools it already had.';
const NOT_READY = 'The environment is NOT ready yet.';
const WORDS = { answer: ' --answer "<the exact answer of the user>"', text: ' --text "<text>"' };

const usageOf = (name) => {
  const { asks } = stepNamed(name);
  return `done ${name}${asks === 'command' ? ' --command "<command>"' : (WORDS[asks] ?? '')}`;
};

function lineOf(name, record) {
  const mark = record ? { done: 'x', declined: '-' }[record.state] : ' ';
  return `  [${mark}] ${name}${record?.words ? `: ${record.words}` : ''}`;
}

function endingOf(setup, broken) {
  const next = nextStep(setup);
  if (next) {
    return [`Next: ${next}`, stepNamed(next).todo, `Then: ${usageOf(next)}`, '', NOT_READY];
  }
  if (broken) {
    return [`${broken.name} no longer holds. ${broken.problem}`, '', NOT_READY];
  }
  return [keepsItsOwnTools(setup) ? READY_WITH_OWN_TOOLS : READY];
}

export const describe = (setup, broken = null) =>
  [
    `This is ${PATHS[setup.path].title}.`,
    ...stepsFor(setup).map((name) => lineOf(name, setup.records[name])),
    '',
    ...endingOf(setup, broken),
  ].join('\n');
