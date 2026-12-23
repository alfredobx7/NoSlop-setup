import { AGENT, GIT, HOOK_NAMES, HOOKS, hooksIn } from '../../templates/shared/checks/hooks/catalog.mjs';
import { AGENT_NAMES } from '../agent-hooks.mjs';

const NONE = 'none';
const ALL = 'all';
const PLACES = { [GIT]: 'Git hooks, for everyone and every agent', [AGENT]: 'Agent hooks, for Claude Code and Codex' };

export const hookList = () =>
  Object.entries(PLACES)
    .flatMap(([place, title]) => [
      `${title}:`,
      ...hooksIn(HOOK_NAMES, place).map((name) => `  ${name}: ${HOOKS[name].does} Without it: ${HOOKS[name].risk}`),
    ])
    .join('\n');

export function readNames(text, option, known) {
  const names = [...new Set((text ?? '').split(',').map((name) => name.trim()))].filter(Boolean);
  const unknown = names.filter((name) => !known.includes(name));
  if (names.length === 0 || (unknown.length > 0 && !(names.length === 1 && [NONE, ALL].includes(names[0])))) {
    throw new Error(
      `Give --${option} with what the user said yes to: ${known.join(', ')}, or "${ALL}" or "${NONE}".${unknown.length > 0 ? ` Unknown: ${unknown.join(', ')}.` : ''}`,
    );
  }
  if (names[0] === NONE) {
    return [];
  }
  return names[0] === ALL ? known : known.filter((name) => names.includes(name));
}

export function readChoice({ hooks: given, agents: givenAgents }) {
  const hooks = readNames(given, 'hooks', HOOK_NAMES);
  const agents = readNames(givenAgents, 'agents', AGENT_NAMES);
  if (hooksIn(hooks, AGENT).length > 0 && agents.length === 0) {
    throw new Error(
      `These hooks need an agent: ${hooksIn(hooks, AGENT).join(', ')}. Give --agents claude, codex or both, or leave the hooks out.`,
    );
  }
  return { hooks, agents };
}

export const risksOf = (hooks) =>
  HOOK_NAMES.filter((name) => !hooks.includes(name)).map((name) => `  ${name}: ${HOOKS[name].risk}`);
