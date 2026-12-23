export const GIT = 'git';
export const AGENT = 'agent';

export const HOOKS = {
  'protect-main': {
    runsIn: GIT,
    does: 'Stops commits and pushes straight to the main branch, and pushes that delete published commits.',
    risk: 'A mistake can go straight to the main branch without a pull request.',
  },
  'check-commit': {
    runsIn: GIT,
    does: 'Runs lint, types and the search for secrets at every commit.',
    risk: 'Errors and secrets can be saved in the history before anyone sees them.',
  },
  'check-push': {
    runsIn: GIT,
    does: 'Stops a push until every check and test is green for that exact commit.',
    risk: 'Code that does not work can be pushed.',
  },
  'ai-names': {
    runsIn: GIT,
    does: 'Stops commits, branches and pull requests that name an AI tool as author.',
    risk: 'An AI tool can be shown as author in the history.',
  },
  dashboard: {
    runsIn: AGENT,
    does: 'Starts the dashboard with every session, before any code is written.',
    risk: 'You have to start the dashboard yourself.',
  },
  pstack: {
    runsIn: AGENT,
    does: 'Stops code edits until the agent has read poteto-mode from pstack. Does nothing when pstack is not installed.',
    risk: 'The agent can write code without knowing how you want to work.',
  },
  'no-bypass': {
    runsIn: AGENT,
    does: 'Stops the agent from going around the git hooks, such as with --no-verify.',
    risk: 'The agent can skip every git hook.',
  },
  'pull-requests': {
    runsIn: AGENT,
    does: 'Makes the agent open pull requests with checks/pr.mjs, and stops it from merging.',
    risk: 'The agent can merge by itself, or open a pull request without test results.',
  },
  'finish-green': {
    runsIn: AGENT,
    does: 'Stops the agent from finishing while its new commits have no green check.',
    risk: 'The agent can say that it is done before the checks have run.',
  },
};

export const HOOK_NAMES = Object.keys(HOOKS);

export const HOOKS_WITHOUT_A_LIST = [
  'protect-main',
  'check-commit',
  'check-push',
  'ai-names',
  'dashboard',
  'pstack',
  'pull-requests',
  'finish-green',
];

export const hooksIn = (names, place) => names.filter((name) => HOOKS[name].runsIn === place);
