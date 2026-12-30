import { cleanLine, lastLines } from '../../templates/shared/checks/gatekeeper/stop.mjs';
import { allBuilds, readBuild, saveBuild, whoseTurn } from './records.mjs';

const NAME = /^[a-z0-9][a-z0-9-]{0,59}$/;
const MOST_CHARACTERS = 20_000;
const MOST_STARTS = 5;
const PLACES = {
  tests: 'An agent writes the tests.',
  lock: 'The tests are being locked.',
  code: 'An agent writes the code.',
  judge: 'The checks and the independent review are running.',
  done: 'Finished. Only the user merges.',
  stopped: 'Stopped. The user decides what happens next.',
};

const text = (description) => ({ type: 'string', description });

const toolsFor = (agents) => [
  {
    name: 'build',
    description:
      'Builds one change from start to pull request: tests, code in a closed sandbox, checks and an independent review. It answers when it is finished, which can take an hour. After an interruption, call it again with the same name and task, and it goes on. Only the user merges.',
    inputSchema: {
      type: 'object',
      properties: {
        name: text('A short name in English, with small letters, digits and -. It is also the name of the branch.'),
        task: text(
          'What the user wants, why, and when it is done. The agent in the sandbox sees nothing else of the chat.',
        ),
        agent: { type: 'string', enum: agents, description: 'Who writes the code. Leave it out for the usual one.' },
      },
      required: ['name', 'task'],
      additionalProperties: false,
    },
  },
  {
    name: 'status',
    description: 'Shows every task and where it is.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

function problemWith({ name, task, agent }, agents) {
  if (typeof name !== 'string' || !NAME.test(name)) return 'Give a name with small letters, digits and -.';
  if (typeof task !== 'string' || !task.trim()) return 'Say what to build in "task".';
  if (task.length > MOST_CHARACTERS) return 'The task is too long. Divide it into smaller ones.';
  if (agent !== undefined && !agents.includes(agent)) return `The user said yes to these agents: ${agents.join(', ')}.`;
  return null;
}

const describe = ({ name, state, problem, result }) =>
  [`${name}: ${PLACES[state] ?? state}`, ...[problem, result].filter(Boolean).flatMap(lastLines)].join('\n');

const isFinished = ({ state }) => ['done', 'stopped'].includes(state);

function demandStart(repository, known, { task }) {
  if (known && known.task !== task) {
    throw new Error('This name belongs to another task. Use a new name.');
  }
  if (known?.starts >= MOST_STARTS) {
    throw new Error(`${describe(known)}\nIt was started ${MOST_STARTS} times. Ask the user what to do.`);
  }
  const other = whoseTurn(repository);
  if (other) throw new Error(`The task ${other} is running now. Wait until it is finished.`);
}

async function build(given, { repository, agents, run }) {
  if (agents.length === 0) throw new Error('This tool needs a finished setup with the gatekeeper and an agent.');
  const problem = problemWith(given, agents);
  if (problem) throw new Error(problem);
  const { name, task, agent = agents[0] } = given;
  const known = readBuild(repository, name);
  if (known && isFinished(known) && known.task === task) return describe(known);
  demandStart(repository, known, given);
  const start = known ?? { name, task, agent, state: 'tests', starts: 0, tries: 1 };
  saveBuild(repository, { ...start, starts: start.starts + 1 });
  await run(name);
  const end = readBuild(repository, name);
  return isFinished(end) ? describe(end) : `${describe(end)}\nCall build again with the same name and task to go on.`;
}

const status = (_given, { repository }) => allBuilds(repository).map(describe).join('\n\n') || 'There is no task yet.';

const WORK = { build, status };

async function callTool({ name, arguments: given = {} }, context) {
  const answer = (message, isError) => ({
    content: [{ type: 'text', text: message }],
    ...(isError ? { isError } : {}),
  });
  try {
    if (!Object.hasOwn(WORK, name)) throw new Error(`There is no tool ${name}.`);
    return answer(await WORK[name](given, context));
  } catch (error) {
    return answer(error.message, true);
  }
}

export async function answerTo({ method, params }, context) {
  if (method === 'initialize') {
    const serverInfo = { name: 'noslop', version: '1' };
    return { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo };
  }
  if (method === 'ping') return {};
  if (method === 'tools/list') return { tools: toolsFor(context.agents) };
  if (method === 'tools/call') return callTool(params, context);
  throw new Error(`Unknown method: ${cleanLine(String(method))}`);
}
