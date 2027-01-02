import { AGENT, GIT, HOOK_NAMES, hooksIn } from '../../templates/shared/checks/hooks/catalog.mjs';
import { NO_SANDBOX } from '../sandbox-choice.mjs';

const PROOF = 'proof';
const STEPS = {
  retell: {
    asks: 'text',
    todo: 'Understand the project and tell the user in your own words what it is, who it is for and which problem it solves. For a new project, ask about the idea first.',
  },
  confirm: {
    asks: 'answer',
    todo: 'Ask the user if your retelling is right. If it is not, run "start --again" and retell it better.',
  },
  'tests-today': {
    asks: 'command',
    todo: 'Run the tests that the project has today, before you suggest anything. If they are red, tell the user, and go on only when they say so, with "decline". If there are no tests, run the usual command of the stack, such as npm test or pytest, so it is seen that nothing runs. Then ask the same way.',
    optional: true,
  },
  stack: { asks: 'answer', todo: 'Agree on the tech stack. Use the stack of the user, or suggest one and say why.' },
  choices: {
    asks: 'answer',
    todo: 'Show what is there today, and go through each area in references/choices.md. Recommend, and let the user choose.',
  },
  consent: {
    asks: 'answer',
    todo: 'Show one list of everything that will be installed, added and changed, with every recommended hook, what it does and the risk without it, and the sandbox, with Docker as the recommendation. An agent writes code only in a sandbox behind the gatekeeper, which needs Docker or Podman for the tests. Without that, choose no agent. One yes is enough. Ask nothing hook by hook, and leave out what the user says no to. Install nothing before the yes.',
  },
  branch: { asks: PROOF, todo: 'Create a branch for the setup. The first commit is the only one that goes to main.' },
  'agent-sandbox': {
    asks: PROOF,
    todo: 'Verify a private agent sandbox with a real stop and restart. Get permission for a model call per agent and a separate reviewer call for Gatekeeper. Each Claude call has a USD 0.25 limit.',
  },
  sandboxes: {
    asks: PROOF,
    todo: 'Prove the sandboxes before anything is installed in the setup. Get permission for a model call per agent and one for each reviewer. Each Claude call has a USD 0.25 limit. The user signs in when it is needed.',
  },
  checks: { asks: PROOF, todo: 'Install what the user said yes to, and add the checks as in references/checks.md.' },
  sandbox: {
    asks: PROOF,
    todo: 'See that the tests run in the sandbox that the user chose, and that it is closed. The program has to be running. The first time takes a few minutes.',
  },
  'git-hooks': { asks: PROOF, needs: GIT, todo: 'Turn on the git hooks: node checks/hooks/turn-on.mjs' },
  'agent-hooks': {
    asks: PROOF,
    needs: AGENT,
    todo: 'See that the agent hooks are in place. add-checks.mjs and update-checks.mjs write the ones that the user said yes to.',
  },
  green: { asks: PROOF, todo: 'Commit the setup and run node checks/check.mjs until it is green.' },
  trial: {
    asks: PROOF,
    todo: 'This step makes one error for each tool and sees that it is stopped. For a check of the project itself, give the error with --error "<name>|<new file that it reads>|<text with an error>".',
  },
  reviewer: {
    asks: 'answer',
    todo: 'Let the user choose the independent reviewer. Create its sandbox with flow.mjs do reviewer, and name it here.',
  },
  placement: { asks: 'answer', todo: 'Ask where to keep this verified setup. Nothing is pushed, published or merged.' },
  report: {
    asks: 'text',
    todo: 'Tell the user in plain words what was set up, what was tested, and what is not done.',
  },
};

const INSTALL = [
  'consent',
  'branch',
  'agent-sandbox',
  'checks',
  'sandbox',
  'git-hooks',
  'agent-hooks',
  'green',
  'trial',
];

export const PATHS = {
  new: { title: 'a new project', steps: ['retell', 'confirm', 'stack', 'choices', ...INSTALL, 'report'] },
  existing: {
    title: 'a project that already has code',
    steps: ['retell', 'confirm', 'tests-today', 'choices', ...INSTALL, 'report'],
    endsEarlyAt: 'choices',
  },
  update: { title: 'a project that already has the NoSlop checks', steps: ['retell', 'confirm', ...INSTALL, 'report'] },
};

export const SANDBOXES_FIRST = 'sandboxes-first';

export const stepNamed = (name) => STEPS[name];

export const mayDecline = (path, name) => Boolean(STEPS[name].optional) || PATHS[path].endsEarlyAt === name;

export function keepsItsOwnTools({ path, records }) {
  const { endsEarlyAt } = PATHS[path];
  return endsEarlyAt !== undefined && records[endsEarlyAt]?.state === 'declined';
}

export const chosenSandbox = ({ records }) => records.consent?.sandbox ?? NO_SANDBOX;

export const chosenHooks = ({ records }) => records.consent?.hooks ?? HOOK_NAMES;

function withoutLockingOutTheAgent(order) {
  const late = ['agent-sandbox', 'agent-hooks'];
  const steps = order.filter((name) => !late.includes(name));
  steps.splice(steps.indexOf('report'), 0, 'agent-sandbox');
  return [...steps, 'agent-hooks'];
}

const withTheLockLast = (order) => [...order.filter((name) => name !== 'agent-hooks'), 'agent-hooks'];

function withSandboxesFirst(order) {
  const steps = order.filter((name) => name !== 'agent-sandbox');
  steps.splice(steps.indexOf('branch') + 1, 0, 'reviewer', 'sandboxes');
  steps.splice(steps.indexOf('trial'), 0, 'agent-sandbox');
  return steps;
}

export const isSandboxesFirst = (setup) => Boolean(setup.draft) && setup.order === SANDBOXES_FIRST;

export function stepsFor(setup) {
  const { steps } = PATHS[setup.path];
  const hooks = chosenHooks(setup);
  const protectedMode = ['sandbox', 'gatekeeper'].includes(setup.records.consent?.agentMode);
  const isPersonal = setup.records.consent?.choices === 'personal';
  const isNeeded = (name) =>
    name === 'agent-sandbox'
      ? protectedMode
      : name === 'sandbox'
        ? chosenSandbox(setup) !== NO_SANDBOX
        : (name === 'agent-hooks' && (protectedMode || (isPersonal && setup.records.consent.agents.length > 0))) ||
          !STEPS[name].needs ||
          hooksIn(hooks, STEPS[name].needs).length > 0;
  const order = steps.filter((name) => isNeeded(name) && !(keepsItsOwnTools(setup) && INSTALL.includes(name)));
  if (isPersonal && protectedMode) return withoutLockingOutTheAgent(order);
  if (!setup.draft && protectedMode && order.includes('agent-hooks')) return withTheLockLast(order);
  if (!setup.draft || !order.includes('checks')) return order;
  if (isSandboxesFirst(setup)) return protectedMode ? withSandboxesFirst(order) : order;
  const phased = order.filter((name) => name !== 'agent-sandbox');
  if (setup.records.consent?.agentMode === 'gatekeeper') phased.splice(phased.indexOf('checks') + 1, 0, 'reviewer');
  if (protectedMode) phased.splice(phased.indexOf('trial'), 0, 'agent-sandbox');
  phased.splice(phased.indexOf('report'), 0, 'placement');
  return phased;
}

export const nextStep = (setup) => stepsFor(setup).find((name) => !setup.records[name]) ?? null;

export function reopen(setup, name) {
  const steps =
    setup.draft || setup.records.consent?.choices === 'personal' ? stepsFor(setup) : PATHS[setup.path].steps;
  const kept = Object.entries(setup.records).filter(([step]) => steps.indexOf(step) < steps.indexOf(name));
  return { ...setup, records: Object.fromEntries(kept) };
}
