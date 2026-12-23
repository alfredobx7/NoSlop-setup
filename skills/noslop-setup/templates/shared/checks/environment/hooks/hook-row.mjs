import { detail, listOf, ON, PROBLEM, row, UNKNOWN } from '../rows.mjs';

const SHOWN = [
  'type',
  'command',
  'args',
  'commandWindows',
  'command_windows',
  'timeout',
  'url',
  'server',
  'tool',
  'prompt',
  'matcher',
];

function addressOf(url) {
  try {
    const { origin, pathname } = new URL(url);
    return pathname === '/' ? origin : `${origin}, and the rest of the address is not shown`;
  } catch {
    return 'an address that this page cannot read';
  }
}

const SUBJECTS = {
  command: ({ command = '', args = [] }) => [command, ...[args].flat()].join(' '),
  http: ({ url }) => addressOf(url),
  mcp_tool: ({ server, tool }) => `${server}: ${tool}`,
  prompt: ({ prompt = '' }) => prompt,
  agent: ({ prompt = '' }) => prompt,
};

function stateOf({ stopped, event }, type, subject, { types, events }) {
  if (stopped) {
    return { state: PROBLEM, before: `Does not run, because ${stopped}. ` };
  }
  if (!events.includes(event)) {
    return { state: UNKNOWN, before: `This page does not know the event ${event}, so it cannot say if this runs. ` };
  }
  if (types.includes(type) && !subject) {
    return { state: PROBLEM, before: 'It does not say what to start' };
  }
  return types.includes(type)
    ? { state: ON, before: '' }
    : { state: UNKNOWN, before: `This page does not know if this agent runs hooks of the type ${type}. ` };
}

export function hookRow(hook, agent) {
  const { event, matcher, handler, source } = hook;
  const name = matcher ? `${event}: ${matcher}` : event;
  if (!handler) {
    return row(name, UNKNOWN, {
      summary: `This page does not understand how ${event} is written in ${source}`,
      source,
    });
  }
  const type = String(handler.type ?? (handler.command ? 'command' : 'unknown'));
  const subject = SUBJECTS[type]?.(handler) ?? '';
  const forWindows = handler.commandWindows ?? handler.command_windows;
  const others = Object.keys(handler).filter((key) => !SHOWN.includes(key));
  const { state, before } = stateOf(hook, type, subject, agent);
  return row(name, state, {
    summary: `${before}${process.platform === 'win32' && forWindows ? forWindows : subject}`,
    source,
    details: [
      detail(type === 'command' ? 'Command' : 'What it starts', subject),
      ...(forWindows ? [detail('Command on Windows', forWindows)] : []),
      detail(
        'How it is set',
        listOf([
          `Event: ${event}`,
          `Matcher: ${matcher || 'none, so it runs every time'}`,
          `Type: ${type}`,
          `Longest time: ${handler.timeout === undefined ? 'not set, so the agent decides' : `${handler.timeout} ${agent.timeUnit ?? 's'}`}`,
          ...(others.length > 0 ? [`Other settings: ${others.join(', ')}`] : []),
        ]),
      ),
    ],
  });
}
