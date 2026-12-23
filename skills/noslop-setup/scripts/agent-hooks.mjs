import { addClaudeSettings, addCodexHooks } from './merge.mjs';

const CLAUDE = {
  name: 'Claude Code',
  file: '.claude/settings.json',
  add: addClaudeSettings,
  template: ['claude', '.claude', 'settings.json'],
};
const CODEX = {
  name: 'Codex',
  file: '.codex/hooks.json',
  add: addCodexHooks,
  template: ['codex', '.codex', 'hooks.json'],
};

export const agentsToSetUp = ({ claude, codex }, has) => [
  ...(claude || has('.claude') ? [CLAUDE] : []),
  ...(codex || has('.codex') || has('.agents') ? [CODEX] : []),
];

export const agentsToUpdate = (has, read) =>
  agentsToSetUp({}, (file) => (file === '.claude' ? read(CLAUDE.file)?.includes('checks/hooks/') : has(file)));

export const hookFiles = (agents, readTemplate) =>
  agents.map(({ file, add, template }) => ({ file, change: (text) => add(text, readTemplate(...template)) }));

export const dashboardNote = (agents) =>
  agents.length > 0
    ? `The dashboard starts with every session in ${agents.map(({ name }) => name).join(' and ')}.${agents.includes(CODEX) ? ' In Codex, the user approves the hook once with /hooks.' : ''}`
    : 'The dashboard does not start by itself, because no agent was found that can start it. Run this again with --claude for Claude Code or --codex for Codex.';
