import { AGENT, hooksIn } from '../templates/shared/checks/hooks/catalog.mjs';
import { mayUseOnHost } from '../templates/shared/checks/hooks/chat-tools.mjs';
import { filesOfPatch } from '../templates/shared/checks/hooks/patch-files.mjs';
import { maySetUpOnHost } from '../templates/shared/checks/hooks/setup-commands.mjs';
import { isDeepStrictEqual } from 'node:util';
import { allowTools, connectionFiles } from './builds/connect.mjs';
import { addClaudeSettings, addCodexHooks, parse } from './merge.mjs';

const AGENTS = {
  claude: {
    name: 'Claude Code',
    file: '.claude/settings.json',
    personalFile: '.claude/settings.local.json',
    add: addClaudeSettings,
    template: ['claude', '.claude', 'settings.json'],
  },
  codex: {
    name: 'Codex',
    file: '.codex/hooks.json',
    personalFile: '.codex/hooks.json',
    add: addCodexHooks,
    template: ['codex', '.codex', 'hooks.json'],
  },
};
const DASHBOARD = /(start|run)-dashboard\.mjs/;

export const AGENT_NAMES = Object.keys(AGENTS);

const hasOurHooks = (text) =>
  text?.includes('Direct host tools are blocked by NoSlop') || /checks\W+hooks\W+/.test(text ?? '');

const hasOurAttribution = (text, defaults) =>
  Boolean(defaults && text?.includes('"sessionUrl"')) &&
  isDeepStrictEqual(parse(text, 'The settings of the agent').attribution, defaults);

export const agentsWithOurHooks = (read) => AGENT_NAMES.filter((name) => hasOurHooks(read(AGENTS[name].file)));

async function noSlopHostGuard(reason, fs, path, mayUse, filesOfPatch, maySetUp) {
  function privateSource(line) {
    const [, , , root, target, options] = line.split(' ');
    if (target !== '/run/sandbox/source' || !options.split(',').includes('ro')) return false;
    const parts = root.split('/');
    const name = parts.pop();
    return parts.pop() === 'private-tasks' && parts.pop() === '.noslop' && /^source-[a-zA-Z0-9]{6}$/.test(name);
  }
  try {
    const input = JSON.parse(fs.readFileSync(0, 'utf8'));
    if (mayUse(input, fs, path, filesOfPatch) || (await maySetUp(input, fs, path))) return;
  } catch {}
  try {
    if (fs.readFileSync('/proc/self/mountinfo', 'utf8').split(String.fromCharCode(10)).some(privateSource)) return;
  } catch {}
  const hookSpecificOutput = {
    hookEventName: 'PreToolUse',
    permissionDecision: 'deny',
    permissionDecisionReason: reason,
  };
  console.log(JSON.stringify({ hookSpecificOutput }));
}

const onOneLine = (program) => program.toString().replace(/\s+/g, ' ');
const SEARCH = 'Searching a folder needs a type or a glob for code, such as *.ts.';
const BLOCKED = `Direct host tools are blocked by NoSlop. Give the change to the tool build of the server noslop. Without that tool, ask the trusted operator to run work.mjs outside the agent. ${SEARCH}`;
const EARLY = 'The agent is locked while NoSlop is being set up.';
const BLOCKED_EARLY = `${EARLY} Run only the steps of flow.mjs, one at a time, written as the guide where.md shows. Give the user every other command to run in an own terminal. ${SEARCH}`;

const guardWith = (reason) => {
  const program = `(${onOneLine(noSlopHostGuard)})('${reason}', require('node:fs'), require('node:path'), ${onOneLine(mayUseOnHost)}, ${onOneLine(filesOfPatch)}, ${onOneLine(maySetUpOnHost)})`;
  return { hooks: [{ type: 'command', command: `node -e "${program}"` }] };
};

const protectedMode = (mode) => ['sandbox', 'gatekeeper'].includes(mode);

function onlyChosen(template, chosen, protect) {
  const wanted = hooksIn(chosen, AGENT);
  const isWanted = ({ command }) =>
    DASHBOARD.test(command)
      ? wanted.includes('dashboard')
      : chosen.includes('review') || wanted.some((name) => name !== 'dashboard');
  const { attribution, hooks } = JSON.parse(template);
  const kept = Object.entries(hooks)
    .map(([event, entries]) => [event, entries.filter((entry) => entry.hooks.every(isWanted))])
    .filter(([, entries]) => entries.length > 0);
  const selected = Object.fromEntries(kept);
  if (protect) {
    selected.PreToolUse = [guardWith(BLOCKED), ...(selected.PreToolUse ?? [])];
  }
  return { attribution: chosen.includes('ai-names') ? attribution : undefined, hooks: selected };
}

export const isEarlyGuard = ({ command }) => Boolean(command?.includes(EARLY));

export const earlyGuards = () =>
  Object.values(AGENTS).map(({ name, personalFile: file }) => ({ name, file, entry: guardWith(BLOCKED_EARLY) }));

const isEmpty = ({ attribution, hooks }) => !attribution && Object.keys(hooks).length === 0;

export function hookFiles({ agents, hooks, agentMode, choices }, readTemplate, read, copy = undefined) {
  const isConnected = agents.includes('claude') && agentMode === 'gatekeeper';
  const files = AGENT_NAMES.map((name) => {
    const template = readTemplate(...AGENTS[name].template);
    const file = choices === 'personal' ? AGENTS[name].personalFile : AGENTS[name].file;
    const text = read(file);
    if (
      text?.includes('Direct host tools are blocked by NoSlop') &&
      !protectedMode(agentMode) &&
      agentMode !== 'local'
    ) {
      throw new Error('Cannot verify the agent mode. Run setup again before changing hooks.');
    }
    return {
      ...AGENTS[name],
      file,
      ours: onlyChosen(template, agents.includes(name) ? hooks : [], agents.includes(name) && protectedMode(agentMode)),
      isChosen: agents.includes(name),
      defaults: JSON.parse(template).attribution,
      text,
    };
  })
    .filter(
      ({ ours, isChosen, text, defaults }) =>
        hasOurHooks(text) || hasOurAttribution(text, defaults) || (isChosen && !isEmpty(ours)),
    )
    .map(({ file, add, ours, defaults, isChosen }) => ({
      file,
      isChosen,
      change: (text) =>
        add === addClaudeSettings ? allowTools(add(text, ours, defaults), isConnected) : add(text, ours, defaults),
    }));
  return [...files, ...connectionFiles({ agents, agentMode }, read, copy)];
}

export function dashboardNote({ agents, hooks, agentMode }) {
  if (protectedMode(agentMode)) {
    const trust = agents.includes('codex') ? ' Approve the hooks with /hooks in Codex after each change.' : '';
    return `Direct host coding is blocked for ${agents.join(', ')} when hooks are enabled. With the gatekeeper, the agent gives each change to the tool build. Otherwise the trusted operator runs work.mjs outside the agent. Hooks cannot enforce OS isolation.${trust}`;
  }
  if (hooksIn(hooks, AGENT).length === 0 || agents.length === 0) {
    return 'No hooks were added for an agent. Start the dashboard with: node checks/dashboard.mjs';
  }
  const names = agents.map((name) => AGENTS[name].name).join(' and ');
  const trust = agents.includes('codex')
    ? ' In Codex, the user approves them with /hooks, once and after every change.'
    : '';
  return `Hooks for ${names}: ${hooksIn(hooks, AGENT).join(', ')}.${trust}`;
}
