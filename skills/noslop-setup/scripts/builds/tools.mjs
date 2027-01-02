import { cleanLine, warn } from '../../templates/shared/checks/gatekeeper/stop.mjs';
import { isProtected } from '../../templates/shared/checks/hooks/protected-branches.mjs';
import { describe, isFinished } from './describe.mjs';
import { addToQueue, removeFromQueue, waitingTasks } from './queue.mjs';
import { allBuilds, readBuild } from './records.mjs';
import { demandStart, isAnswered, prepareStart, RETELL, runningTask, startNext, whyNotContinued } from './start.mjs';
import { whoseTurn } from './turn.mjs';

const NAME = /^[a-z0-9][a-z0-9-]{0,59}$/;
const MOST_CHARACTERS = 20_000;
const text = (description) => ({ type: 'string', description });

const STARTS_BY_ITSELF = 'They run one at a time, and start by themselves, also when this chat is closed.';
const STANDS_STILL =
  'Nothing is running. To go on, call build with only the name of the task that was interrupted, or of the first one that waits.';
const NAME_OF_A_TASK = 'A short name in English, with small letters, digits and -. It is also the name of the branch.';
const APPROVED_TEXT =
  'The description that the user approved: what, why, what is not included and when it is done. The agent in the sandbox sees nothing else of the chat.';
const WORDS_OF_THE_USER = 'The exact words that the user approved the description with. Never write them yourself.';
const agentAmong = (agents) => ({
  type: 'string',
  enum: agents,
  description: 'Who writes the code. Leave it out for the usual one.',
});

const toolsFor = (agents) => [
  {
    name: 'build',
    description: `Builds one change from start to pull request: tests, code in a closed sandbox, checks and an independent review. ${RETELL} It answers when it is finished, which can take an hour. After an interruption, call it again with only the same name, and it goes on. Only the user merges.`,
    inputSchema: {
      type: 'object',
      properties: {
        name: text(NAME_OF_A_TASK),
        task: text(APPROVED_TEXT),
        approval: text(WORDS_OF_THE_USER),
        agent: agentAmong(agents),
        continue: {
          type: 'boolean',
          description:
            'Use true only when the user has asked to go on with a stopped task. It gives the task one new round of tries.',
        },
      },
      required: ['name'],
      additionalProperties: false,
    },
  },
  {
    name: 'queue',
    description:
      'Saves several approved tasks and answers at once. They run one at a time, in this order, also when the chat is closed. Use it for the parts of a large task that the user approved as one list, or for a long run. Each part must work on its own, because it starts from the newest main. Use status to see how it goes.',
    inputSchema: {
      type: 'object',
      properties: {
        tasks: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            properties: { name: text(NAME_OF_A_TASK), task: text(APPROVED_TEXT), agent: agentAmong(agents) },
            required: ['name', 'task'],
            additionalProperties: false,
          },
        },
        approval: text(WORDS_OF_THE_USER),
      },
      required: ['tasks', 'approval'],
      additionalProperties: false,
    },
  },
  {
    name: 'cancel',
    description:
      'Removes one task that waits in the queue, when the user asks for it. It does not stop a task that runs.',
    inputSchema: {
      type: 'object',
      properties: { name: text('The name of the task.') },
      required: ['name'],
      additionalProperties: false,
    },
  },
  {
    name: 'status',
    description: 'Shows every task and where it is.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

function problemWith(given, agents, known) {
  const { name, task, agent } = given;
  if (!isName(name)) return 'Give a name with small letters, digits and -.';
  const whyNot = whyNotContinued(known, given);
  if (whyNot) return whyNot;
  if (typeof task !== 'string' || !task.trim()) return 'Say what to build in "task".';
  if (task.length > MOST_CHARACTERS) return 'The task is too long. Divide it into smaller ones.';
  if (agent !== undefined && !agents.includes(agent)) return `The user said yes to these agents: ${agents.join(', ')}.`;
  return null;
}

const isName = (name) => typeof name === 'string' && NAME.test(name);

function checkedTask(asked, { repository, agents }) {
  if (agents.length === 0) throw new Error('This tool needs a finished setup with the gatekeeper and an agent.');
  const saved = isName(asked.name) ? readBuild(repository, asked.name) : null;
  const waiting = waitingTasks(repository).find(({ name }) => name === asked.name);
  const given = { ...asked, task: asked.task ?? saved?.task ?? waiting?.task };
  const problem = problemWith(given, agents, saved);
  if (problem) throw new Error(problem);
  if (isProtected(repository, given.name)) throw new Error(`${given.name} is a protected branch. Use another name.`);
  if (waiting && waiting.task !== given.task) throw new Error('This name belongs to another task. Use a new name.');
  const task = { ...waiting, ...given, agent: given.agent ?? saved?.agent ?? waiting?.agent ?? agents[0] };
  if (!isAnswered(saved, task)) demandStart(saved, task);
  return task;
}

function describeWaiting(repository, whatHappens) {
  const names = waitingTasks(repository).map(({ name }) => name);
  return names.length === 0 ? '' : `Waiting, in this order: ${names.join(', ')}. ${whatHappens}`;
}

function startQueue({ repository, start }) {
  const answer = describeWaiting(repository, STARTS_BY_ITSELF);
  startNext(repository, start).catch((error) => warn(error.message));
  return answer;
}

async function waitForTurn(task, { repository }) {
  const running = await runningTask(repository);
  if (running === task.name) throw new Error(`The task ${task.name} is running now. Wait until it is finished.`);
  addToQueue(repository, task);
  return `${running ?? 'Another task'} is running now, so ${task.name} waits for its turn.`;
}

async function buildNow(name, { repository, run }) {
  removeFromQueue(repository, name);
  await run(name);
  const end = readBuild(repository, name);
  return isFinished(end) ? describe(end) : `${describe(end)}\nCall build again with only the same name to go on.`;
}

async function build(asked, context) {
  const { repository } = context;
  const task = checkedTask(asked, context);
  const known = readBuild(repository, task.name);
  if (isAnswered(known, task)) return describe(known);
  let outcome = 'refused';
  try {
    outcome = await prepareStart(repository, task);
    if (outcome === 'taken') return `${await waitForTurn(task, context)}\n${startQueue(context)}`;
  } finally {
    if (['answered', 'refused'].includes(outcome)) startQueue(context);
  }
  return outcome === 'started' ? buildNow(task.name, context) : describe(readBuild(repository, task.name));
}

async function queue({ tasks, approval }, context) {
  const { repository } = context;
  if (!Array.isArray(tasks) || tasks.length === 0) throw new Error('Give the approved parts in "tasks", in order.');
  const checked = tasks.map((task) => checkedTask({ ...task, approval }, context));
  if (new Set(checked.map(({ name }) => name)).size < checked.length) throw new Error('Two tasks have the same name.');
  const running = await runningTask(repository);
  if (checked.some(({ name }) => name === running))
    throw new Error(`The task ${running} is running now. Leave it out.`);
  for (const task of checked) addToQueue(repository, task);
  return startQueue(context);
}

function cancel({ name }, { repository }) {
  if (!waitingTasks(repository).some((task) => task.name === name)) {
    throw new Error(`No task with the name ${cleanLine(String(name))} waits in the queue, so nothing was removed.`);
  }
  removeFromQueue(repository, name);
  return `${name} was removed from the queue. Nothing of it was built.`;
}

async function status(_given, { repository }) {
  const tasks = allBuilds(repository).map(describe);
  const whatHappens = (await whoseTurn(repository)) ? STARTS_BY_ITSELF : STANDS_STILL;
  return [...tasks, describeWaiting(repository, whatHappens)].filter(Boolean).join('\n\n') || 'There is no task yet.';
}

const WORK = { build, queue, cancel, status };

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
