import { hookList, risksOf } from './hook-choice.mjs';
import { NO_SANDBOX, SANDBOX_RISK, sandboxList } from '../sandbox-choice.mjs';
import {
  chosenHooks,
  chosenSandbox,
  isSandboxesFirst,
  keepsItsOwnTools,
  nextStep,
  PATHS,
  stepNamed,
  stepsFor,
} from './steps.mjs';

const READY = 'Every step is done. The environment is ready.';
const READY_WITH_OWN_TOOLS =
  'Every step is done. Nothing from NoSlop was added, so NoSlop does not stop a push to the main branch. The environment is ready with the tools it already had.';
const NOT_READY = 'The environment is NOT ready yet.';
const CONSENT =
  'done consent --hooks <names, all or none> --agents <claude, codex, all or none> --sandbox <docker, podman or none> --choices <project or personal> [--reviewer <sandbox>]';
const WORDS = { answer: ' --answer "<the exact answer of the user>"', text: ' --text "<text>"' };

const usageOf = (name, setup) => {
  if (name === 'sandboxes') return 'done sandboxes --live --agent-test';
  if (name === 'agent-sandbox' && isSandboxesFirst(setup)) return 'done agent-sandbox';
  if (name === 'agent-sandbox') return 'done agent-sandbox --live --agent-test';
  if (name === 'reviewer')
    return 'done reviewer --reviewer <sandbox> [--reserve <another sandbox>] --answer "<user choice>"';
  if (name === 'placement') return 'done placement --keep <private|local-main|share> --answer "<user choice>"';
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

const SIGN_IN =
  'The agents need sign-in of their own in the sandboxes, in addition to Docker login. Choose separate sign-in for each new sandbox or shared access. Shared access lets other sandboxes use your account and may incur usage charges.';

function signInHelp({ agents, agentMode }) {
  const lines = [
    'For separate sign-in add --wait-for-login to the trial. A new task may need sign-in again. Continue it with --resume and the printed sandbox name.',
    'For shared access the user runs the optional command on the host. Check the scope first. Never paste passwords, keys or codes into chat.',
  ];
  if (agents.includes('codex')) {
    lines.push('Codex in one sandbox: sbx exec -it <name> codex login --device-auth');
    lines.push('Codex shared across sandboxes: sbx secret set openai --oauth');
  }
  if (agents.includes('claude')) {
    lines.push('Claude in one sandbox: sbx secret set anthropic --sandbox <name>');
    lines.push('Claude shared API key: sbx secret set anthropic');
  }
  if (agentMode === 'gatekeeper') lines.push('Verify the reviewer separately before starting the trial.');
  return lines;
}

function guidance(setup, next) {
  if (setup.draft && next === 'confirm')
    return 'Ask whether the project description is correct. If not, run flow.mjs draft in the original project and describe it again.';
  if (setup.draft && next === 'branch') return 'Use the existing private setup/noslop branch.';
  if (next === 'agent-sandbox' && isSandboxesFirst(setup))
    return 'This binds the proven sandboxes to the finished rules. No model is used.';
  return stepNamed(next).todo;
}

function endingOf(setup, broken) {
  const next = nextStep(setup);
  if (next) {
    return [
      `Next: ${next}`,
      guidance(setup, next),
      ...(next === 'placement'
        ? [
            'private keeps this copy only. local-main waits for your fast-forward. share prepares a local branch for later publication. Review the settings before exporting.',
          ]
        : []),
      ...(next === 'consent' ? [hookList(), sandboxList(), SIGN_IN] : []),
      ...((isSandboxesFirst(setup) ? 'sandboxes' : 'agent-sandbox') === next ? signInHelp(setup.records.consent) : []),
      `Then: ${usageOf(next, setup)}`,
      '',
      NOT_READY,
    ];
  }
  if (broken?.name === 'copy') {
    return [broken.problem, '', NOT_READY];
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
    ...(setup.where ? [`Place: ${setup.where.use}.`] : []),
    ...(setup.copy ? [`The copy: ${setup.copy}`] : []),
    ...stepsFor(setup).map((name) => lineOf(name, setup.records[name])),
    '',
    ...endingOf(setup, broken),
  ].join('\n');
