import { group, nothing, once, PROBLEM, row, UNKNOWN } from '../rows.mjs';
import { AGENTS } from './agent-table.mjs';
import { hookRow } from './hook-row.mjs';
import { withScript } from './hook-script.mjs';

function rowsOf(agent, { files, hooks, unknown }) {
  const rows = [
    ...files
      .filter(({ problem }) => problem)
      .map(({ source, problem }) => row(source, PROBLEM, { summary: problem, source })),
    ...hooks.map((hook) => hookRow(hook, agent)),
    ...unknown.map(({ name, source, problem }) => row(name ?? source, UNKNOWN, { summary: problem, source })),
  ];
  const read = files.filter(({ isThere }) => isThere).map(({ source }) => source);
  return rows.length > 0 ? rows : [nothing('No hooks', `There are no hooks in ${read.join(' or ')}`)];
}

const isUsed = ({ files, hooks, unknown }) => files.some(({ isThere }) => isThere) || hooks.length + unknown.length > 0;

function readAgent(agent, project) {
  const found = agent.read(project);
  const checked = (hooks = []) => hooks.map((hook) => withScript(hook, project));
  return { ...found, own: checked(found.own), hooks: checked(found.hooks) };
}

export const readAgents = (project) => AGENTS.map((agent) => ({ agent, found: once(() => readAgent(agent, project)) }));

export const agentGroups = (agents) =>
  agents
    .map(({ agent, found }) => group(agent.name, agent.about, () => (isUsed(found()) ? rowsOf(agent, found()) : [])))
    .filter(({ rows }) => rows.length > 0);

export function ourAgents(agents) {
  return agents.slice(0, 2).map(({ agent, found }) => {
    const { ownFiles, own } = found();
    const [{ source }] = ownFiles;
    const isThere = ownFiles.some((file) => file.isThere);
    const problem = ownFiles.find((file) => file.problem)?.problem ?? (isThere ? null : `${source} does not exist`);
    return { agent: agent.name, key: agent.key, file: source, isThere, hooks: own, problem };
  });
}
