import { AGENT, HOOKS } from '../../hooks/catalog.mjs';
import { SETTINGS_FILE } from '../../settings.mjs';
import { detail, nothing, OFF, ON, PROBLEM, row, sentenceOf, UNKNOWN } from '../rows.mjs';
import { howToTurnOn } from './turn-on-command.mjs';

const BOTH_COMMITS = ['pre-commit', 'pre-merge-commit'];
const GIT_FILES = {
  'protect-main': [...BOTH_COMMITS, 'pre-push'],
  'check-commit': BOTH_COMMITS,
  'check-push': ['pre-push'],
  'ai-names': ['commit-msg', 'pre-push'],
  review: ['pre-commit'],
};
const RUNNER = /checks\W+hooks\W+claude-hook\.mjs/;
const DASHBOARD = /checks\W+hooks\W+(start|run)-dashboard\.mjs/;
const EDIT = /^(Edit|apply_patch)$/;
const COMMAND = /^Bash$/;
const MOMENTS = {
  dashboard: [{ event: 'SessionStart', script: DASHBOARD }],
  pstack: [{ event: 'PreToolUse', tool: EDIT }, { event: 'PostToolUse' }],
  'tests-first': [{ event: 'PreToolUse', tool: EDIT }],
  'no-bypass': [
    { event: 'PreToolUse', tool: COMMAND },
    { event: 'PreToolUse', tool: EDIT },
  ],
  'pull-requests': [{ event: 'PreToolUse', tool: COMMAND }],
  'finish-green': [{ event: 'SessionStart' }, { event: 'Stop' }],
};
const TOOLS = ['Edit', 'apply_patch', 'Bash'];
const ONLY_NAMES = /^[\w\s,|-]*$/;

function matches(matcher, tool) {
  if (!matcher || matcher === '*') {
    return true;
  }
  if (ONLY_NAMES.test(matcher)) {
    return matcher.split(/[|,]/).some((name) => name.trim() === tool);
  }
  try {
    return new RegExp(matcher).test(tool);
  } catch {
    return false;
  }
}

const isStarted = (hooks, { event, tool, script = RUNNER }) =>
  hooks.some(
    (hook) =>
      hook.event === event &&
      !hook.stopped &&
      script.test(hook.command) &&
      (!tool || TOOLS.some((name) => tool.test(name) && matches(hook.matcher, name))),
  );

const reasonToRun = ({ given }) =>
  'hooks' in given ? 'Chosen' : `In force, because ${SETTINGS_FILE} has no list of hooks`;

function connection(name, { agent, file, hooks, problem }) {
  const missing = MOMENTS[name].filter((moment) => !isStarted(hooks, moment)).map(({ event }) => event);
  const isOurs = ({ command }) => RUNNER.test(command) || DASHBOARD.test(command);
  const stopped = hooks.find((hook) => hook.stopped && isOurs(hook))?.stopped;
  return {
    agent,
    isOn: missing.length === 0,
    reason: problem ?? stopped ?? `${file} does not start it at ${sentenceOf(missing)}`,
  };
}

function agentHook(name, { project, ourAgents, settings }) {
  const agents = ourAgents();
  const connections = agents.map((agent) => connection(name, agent));
  const on = connections.filter(({ isOn }) => isOn).map(({ agent }) => agent);
  const off = connections
    .filter(({ isOn }) => !isOn)
    .map(({ agent, reason }) => `Not connected for ${agent}: ${reason}`);
  return on.length > 0
    ? { state: ON, place: [`Connected in ${sentenceOf(on)}`, ...off].join('. ') }
    : {
        state: PROBLEM,
        place: `${reasonToRun(settings())}, but not connected. ${howToTurnOn(project, name, agents)}. ${off.join('. ')}`,
      };
}

function gitHook(name, { gitHooks, settings }) {
  const { folder, files } = gitHooks();
  const ours = files.filter(({ isOurs }) => isOurs);
  const missing = GIT_FILES[name].filter((event) => !ours.some((file) => file.name === event));
  const broken = ours.find((file) => GIT_FILES[name].includes(file.name) && file.problem);
  const unclear = files.filter(({ name: event, doubt }) => missing.includes(event) && doubt);
  const notThere = missing.filter((event) => !unclear.some(({ name: other }) => other === event));
  if (unclear.length > 0 && notThere.length === 0) {
    return { state: UNKNOWN, place: unclear.map(({ name: event, doubt }) => `${event}: ${doubt}`).join('. ') };
  }
  if (notThere.length > 0) {
    return {
      state: PROBLEM,
      place: `${reasonToRun(settings())}, but not connected. No hook of ours for ${sentenceOf(notThere)} in ${folder}. Run node checks/hooks/turn-on.mjs`,
    };
  }
  return broken ? { state: PROBLEM, place: `${broken.name}: ${broken.problem}` } : { state: ON, place: 'On in git' };
}

export function noslopHooks(context) {
  const { settings: known, isThere } = context.settings();
  return Object.entries(HOOKS).map(([name, { runsIn, does, risk }]) => {
    if (!known) {
      return {
        name,
        does,
        risk,
        state: isThere ? UNKNOWN : OFF,
        place: isThere ? 'Not known, because the settings could not be read' : 'Not chosen',
      };
    }
    const isChosen = known.hooks.includes(name);
    const found = runsIn === AGENT ? () => agentHook(name, context) : () => gitHook(name, context);
    return { name, does, risk, ...(isChosen ? found() : { state: OFF, place: 'Not chosen' }) };
  });
}

export function noslopHookRows(context) {
  const { isThere, problem } = context.settings();
  if (!isThere) {
    return [nothing('No NoSlop hooks', `This project has no ${SETTINGS_FILE}, so none is chosen`)];
  }
  return [
    ...(problem ? [row(SETTINGS_FILE, PROBLEM, { summary: problem, source: SETTINGS_FILE })] : []),
    ...context.noslop().map(({ name, does, risk, state, place }) =>
      row(name, state, {
        summary: state === PROBLEM ? place : `${place}. ${does}`,
        source: SETTINGS_FILE,
        details: [
          detail('What it does', does),
          detail(state === ON ? 'What it protects against' : 'The risk without it', risk),
        ],
      }),
    ),
  ];
}
