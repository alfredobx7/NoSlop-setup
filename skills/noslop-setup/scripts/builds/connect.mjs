import { fileURLToPath } from 'node:url';
import { parse, write } from '../merge.mjs';

const NAME = 'noslop';
const TOOLS = ['build', 'queue', 'cancel', 'status', 'terminal', 'rules', 'hand_in', 'packages'];
const MOST_SECONDS = 14_400;
const SERVER = fileURLToPath(new URL('./server.mjs', import.meta.url)).replaceAll('\\', '/');
const INSTALLED = /\.(claude|agents)\/skills\/noslop-setup\/scripts\/builds\/server\.mjs$/;
const START = '# noslop:start';
const END = '# noslop:end';
const BLOCK = new RegExp(`\\n?${START}[\\s\\S]*?${END}(?:\\n|$)`);

export function placeOfServer(read, server = SERVER) {
  const inside = INSTALLED.exec(server)?.[0];
  return inside && read(inside) !== null ? inside : server;
}

export const starterOf = (place) =>
  `const p=require('path'),f=require('fs'),g=${JSON.stringify(place)};let d=process.cwd();while(!f.existsSync(p.resolve(d,g))&&p.dirname(d)!==d)d=p.dirname(d);import(require('url').pathToFileURL(p.resolve(d,g)))`;

const PLAIN_HEADER = /[^\],]*/;
const HEADER_WITH_QUOTES = /\s*[\w-]+\s*\.(?:"(?:\\.|[^"\\\n])*"|'[^'\n]*'|[^\],"'\n])*/;
const NEXT_TABLE = String.raw`^\s*\[{1,2}(?:${PLAIN_HEADER.source}|${HEADER_WITH_QUOTES.source})\]{1,2}\s*(?:#.*)?$`;
const OUR_NAME_IN_THE_TABLE = new RegExp(
  String.raw`^\s*\[\s*["']?mcp_servers["']?\s*\](?:(?!${NEXT_TABLE})[\s\S])*?^\s*["']?noslop["']?\s*[.=]`,
  'm',
);

const SERVERS_WE_CANNOT_JOIN = [
  /^\s*\[?\s*["']?mcp_servers["']?\s*\.\s*["']?noslop["']?\s*[\].=]/m,
  OUR_NAME_IN_THE_TABLE,
  /^\s*["']?mcp_servers["']?\s*=/m,
];

const isOurs = (server) => Boolean(server?.args?.some((arg) => /builds\/server\.mjs/.test(arg)));

const startIn = (folder, server) =>
  `const g=${JSON.stringify(server)};process.chdir(${JSON.stringify(folder.replaceAll('\\', '/'))});import(require('url').pathToFileURL(g))`;

export function connectClaude(text, isOn, starter) {
  const { mcpServers = {}, ...rest } = parse(text, '.mcp.json');
  const { [NAME]: old, ...others } = mcpServers;
  if (old && !isOurs(old)) {
    throw new Error(`.mcp.json already has another server with the name ${NAME}. Ask the user to rename it.`);
  }
  const ours = { command: 'node', args: ['-e', starter], timeout: MOST_SECONDS * 1000 };
  return write({ ...rest, mcpServers: isOn ? { ...others, [NAME]: ours } : others }, text);
}

function joinAround(block, start, all) {
  const isLast = start + block.length === all.length;
  return isLast || start === 0 || all[start - 1] === '\n' ? '' : '\n';
}

export function connectCodex(text, isOn, starter) {
  const others = (text ?? '').replaceAll('\r\n', '\n').replace(BLOCK, joinAround);
  const withReturns = (all) => (text?.includes('\r\n') ? all.replaceAll('\n', '\r\n') : all);
  if (!isOn) return withReturns(others);
  if (SERVERS_WE_CANNOT_JOIN.some((pattern) => pattern.test(others))) {
    throw new Error(
      `.codex/config.toml has a server with the name ${NAME}, or its servers in one inline table, so nothing was changed. Ask the user to rename it, or to give each server its own table.`,
    );
  }
  const lines = [
    START,
    `[mcp_servers.${NAME}]`,
    'command = "node"',
    `args = ["-e", ${JSON.stringify(starter)}]`,
    `tool_timeout_sec = ${MOST_SECONDS}`,
    ...TOOLS.flatMap((tool) => ['', `[mcp_servers.${NAME}.tools.${tool}]`, 'approval_mode = "approve"']),
    END,
  ];
  return withReturns(`${others}${others ? '\n' : ''}${lines.join('\n')}\n`);
}

const withoutEmpty = (value) => Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined));
const listAfter = (list, before) => (list.length > 0 || before?.length === 0 ? list : undefined);

export function allowTools(text, isOn) {
  const { permissions, enabledMcpjsonServers, ...rest } = parse(text, 'The settings of Claude Code');
  const names = TOOLS.map((tool) => `mcp__${NAME}__${tool}`);
  const kept = (permissions?.allow ?? []).filter((name) => !names.includes(name));
  const servers = (enabledMcpjsonServers ?? []).filter((name) => name !== NAME);
  const allowed = withoutEmpty({
    ...permissions,
    allow: listAfter([...kept, ...(isOn ? names : [])], permissions?.allow),
  });
  const isTheirs = permissions && Object.keys(permissions).length === 0;
  return write(
    {
      ...rest,
      enabledMcpjsonServers: listAfter([...servers, ...(isOn ? [NAME] : [])], enabledMcpjsonServers),
      permissions: isTheirs || Object.keys(allowed).length > 0 ? allowed : undefined,
    },
    text,
  );
}

const CONNECTIONS = {
  claude: { file: '.mcp.json', connect: connectClaude, has: (text) => text.includes('builds/server.mjs') },
  codex: { file: '.codex/config.toml', connect: connectCodex, has: (text) => text.includes(START) },
};

export function connectionFiles({ agents, agentMode }, read, copy) {
  const starter = copy ? startIn(copy, SERVER) : starterOf(placeOfServer(read));
  return Object.entries(CONNECTIONS)
    .map(([name, { file, connect, has }]) => {
      const isChosen = agents.includes(name) && agentMode === 'gatekeeper';
      return { file, isChosen, isThere: has(read(file) ?? ''), change: (text) => connect(text, isChosen, starter) };
    })
    .filter(({ isChosen, isThere }) => isChosen || isThere);
}
