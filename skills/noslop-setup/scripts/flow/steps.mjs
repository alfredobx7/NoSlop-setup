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
    todo: 'Show one list of everything that will be installed, added and changed. Install nothing before the yes.',
  },
  branch: { asks: PROOF, todo: 'Create a branch for the setup. The first commit is the only one that goes to main.' },
  checks: { asks: PROOF, todo: 'Install what the user said yes to, and add the checks as in references/checks.md.' },
  'main-protected': { asks: PROOF, todo: 'Turn on the git hooks: node checks/hooks/turn-on.mjs' },
  dashboard: {
    asks: PROOF,
    todo: 'Offer the hook that starts the dashboard with every session, and add it with --claude or --codex.',
    optional: true,
  },
  green: { asks: PROOF, todo: 'Commit the setup and run node checks/check.mjs until it is green.' },
  trial: {
    asks: PROOF,
    todo: 'This step makes one error for each tool and sees that it is stopped. For a check of the project itself, give the error with --error "<name>|<new file that it reads>|<text with an error>".',
  },
  report: {
    asks: 'text',
    todo: 'Tell the user in plain words what was set up, what was tested, and what is not done.',
  },
};

const INSTALL = ['consent', 'branch', 'checks', 'main-protected', 'dashboard', 'green', 'trial'];

export const PATHS = {
  new: { title: 'a new project', steps: ['retell', 'confirm', 'stack', 'choices', ...INSTALL, 'report'] },
  existing: {
    title: 'a project that already has code',
    steps: ['retell', 'confirm', 'tests-today', 'choices', ...INSTALL, 'report'],
    endsEarlyAt: 'choices',
  },
  update: { title: 'a project that already has the NoSlop checks', steps: ['retell', 'confirm', ...INSTALL, 'report'] },
};

export const stepNamed = (name) => STEPS[name];

export const mayDecline = (path, name) => Boolean(STEPS[name].optional) || PATHS[path].endsEarlyAt === name;

export function keepsItsOwnTools({ path, records }) {
  const { endsEarlyAt } = PATHS[path];
  return endsEarlyAt !== undefined && records[endsEarlyAt]?.state === 'declined';
}

export function stepsFor(setup) {
  const { steps } = PATHS[setup.path];
  return keepsItsOwnTools(setup) ? steps.filter((name) => !INSTALL.includes(name)) : steps;
}

export const nextStep = (setup) => stepsFor(setup).find((name) => !setup.records[name]) ?? null;

export function reopen(setup, name) {
  const { steps } = PATHS[setup.path];
  const kept = Object.entries(setup.records).filter(([step]) => steps.indexOf(step) < steps.indexOf(name));
  return { ...setup, records: Object.fromEntries(kept) };
}
