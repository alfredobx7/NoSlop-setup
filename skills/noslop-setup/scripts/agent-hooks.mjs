import { AGENT, hooksIn } from '../templates/shared/checks/hooks/catalog.mjs';
import { isDeepStrictEqual } from 'node:util';
import { addClaudeSettings, addCodexHooks, parse } from './merge.mjs';

const AGENTS = {
  claude: {
    name: 'Claude Code',
    file: '.claude/settings.json',
    add: addClaudeSettings,
    template: ['claude', '.claude', 'settings.json'],
  },
  codex: {
    name: 'Codex',
    file: '.codex/hooks.json',
    add: addCodexHooks,
    template: ['codex', '.codex', 'hooks.json'],
  },
};
const DASHBOARD = /(start|run)-dashboard\.mjs/;

export const AGENT_NAMES = Object.keys(AGENTS);

const hasOurHooks = (text) => /checks\W+hooks\W+/.test(text ?? '');

const hasOurAttribution = (text, defaults) =>
  Boolean(defaults && text?.includes('"sessionUrl"')) &&
  isDeepStrictEqual(parse(text, 'The settings of the agent').attribution, defaults);

export const agentsWithOurHooks = (read) => AGENT_NAMES.filter((name) => hasOurHooks(read(AGENTS[name].file)));

function onlyChosen(template, chosen) {
  const wanted = hooksIn(chosen, AGENT);
  const isWanted = ({ command }) =>
    DASHBOARD.test(command)
      ? wanted.includes('dashboard')
      : chosen.includes('review') || wanted.some((name) => name !== 'dashboard');
  const { attribution, hooks } = JSON.parse(template);
  const kept = Object.entries(hooks)
    .map(([event, entries]) => [event, entries.filter((entry) => entry.hooks.every(isWanted))])
    .filter(([, entries]) => entries.length > 0);
  return { attribution: chosen.includes('ai-names') ? attribution : undefined, hooks: Object.fromEntries(kept) };
}

const isEmpty = ({ attribution, hooks }) => !attribution && Object.keys(hooks).length === 0;

export function hookFiles({ agents, hooks }, readTemplate, read) {
  return AGENT_NAMES.map((name) => {
    const template = readTemplate(...AGENTS[name].template);
    return {
      ...AGENTS[name],
      ours: onlyChosen(template, agents.includes(name) ? hooks : []),
      isChosen: agents.includes(name),
      defaults: JSON.parse(template).attribution,
      text: read(AGENTS[name].file),
    };
  })
    .filter(
      ({ ours, isChosen, text, defaults }) =>
        hasOurHooks(text) || hasOurAttribution(text, defaults) || (isChosen && !isEmpty(ours)),
    )
    .map(({ file, add, ours, defaults }) => ({ file, change: (text) => add(text, ours, defaults) }));
}

export function dashboardNote({ agents, hooks }) {
  if (hooksIn(hooks, AGENT).length === 0 || agents.length === 0) {
    return 'No hooks were added for an agent. Start the dashboard with: node checks/dashboard.mjs';
  }
  const names = agents.map((name) => AGENTS[name].name).join(' and ');
  const trust = agents.includes('codex')
    ? ' In Codex, the user approves them with /hooks, once and after every change.'
    : '';
  return `Hooks for ${names}: ${hooksIn(hooks, AGENT).join(', ')}.${trust}`;
}
