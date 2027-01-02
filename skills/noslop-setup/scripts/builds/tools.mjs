import { RULES_TOOL } from '../change-rules/tool.mjs';
import { propose } from '../change-rules/proposal.mjs';
import { cleanLine, warn } from '../../templates/shared/checks/gatekeeper/stop.mjs';
import { isAiBranch } from '../../templates/shared/checks/hooks/ai-names.mjs';
import { isChosen } from '../../templates/shared/checks/hooks/chosen.mjs';
import { isProtected } from '../../templates/shared/checks/hooks/protected-branches.mjs';
import { describe, isFinished } from './describe.mjs';
import { HAND_IN_TOOL, handIn } from './hand-in.mjs';
import { changePackages, PACKAGES_TOOL } from './packages.mjs';
import { addToQueue, removeFromQueue, waitingTasks } from './queue.mjs';
import { readBuild } from './records.mjs';
import { recheckAll } from './recheck.mjs';
import { describeWaiting, reportOf, TIME_IS_OVER } from './report.mjs';
import {
  demandStart,
  isAnswered,
  isApproval,
  isTimeOver,
  prepareStart,
  RETELL,
  runningTask,
  startNext,
  whyNotContinued,
} from './start.mjs';
import { runInTerminal } from './terminal.mjs';
import { text } from './text-field.mjs';
import { whoseTurn } from './turn.mjs';

const NAME = /^[a-z0-9][a-z0-9-]{0,59}$/;
const MOST_CHARACTERS = 20_000;

const MOST_HOURS = 24;
const MILLISECONDS_PER_HOUR = 3_600_000;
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
            required: ['name'],
            additionalProperties: false,
          },
        },
        approval: text(WORDS_OF_THE_USER),
        hours: {
          type: 'number',
          description:
            'For how many hours new tasks may start. Ask the user when they have not said it. A task that runs is always finished.',
        },
      },
      required: ['tasks', 'approval', 'hours'],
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
    name: 'terminal',
    description:
      'Runs one shell command in a closed sandbox with a copy of the last commit, such as a test, a search or a script that looks at the code. It has no network, no secrets and no way to the computer. Every call starts with a new copy and keeps nothing, so join commands that need each other with &&. To change the project, use build.',
    inputSchema: {
      type: 'object',
      properties: { command: text('The command for sh, in the folder of the project.') },
      required: ['command'],
      additionalProperties: false,
    },
  },
  RULES_TOOL,
  HAND_IN_TOOL,
  PACKAGES_TOOL,
  {
    name: 'status',
    description:
      'The report for the user: pull requests in the order to merge them, stopped tasks with the reason, what runs and what waits. Show it in chat after a long run.',
    inputSchema: {
      type: 'object',
      properties: {
        recheck: {
          type: 'boolean',
          description:
            'Use true when something was merged and pull requests are still open. Each open one is tried with the newest main, and the report says which are still ready. It changes nothing on GitHub, and can take some minutes for each.',
        },
      },
      additionalProperties: false,
    },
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

const NEEDS_SETUP = 'This tool needs a finished setup with the gatekeeper and an agent.';
const FIELDS_OF_A_TASK = ['name', 'task', 'approval', 'agent', 'continue'];
const onlyKnownFields = (given) =>
  Object.fromEntries(
    FIELDS_OF_A_TASK.filter((field) => given[field] !== undefined).map((field) => [field, given[field]]),
  );

function demandBranchName(repository, name) {
  if (isProtected(repository, name)) throw new Error(`${name} is a protected branch. Use another name.`);
  if (isAiBranch(name) && isChosen(repository, 'ai-names')) {
    throw new Error(`The name ${name} names an AI tool, and it becomes the name of the branch. Use another name.`);
  }
}

function checkedTask(given, { repository, agents }) {
  const asked = onlyKnownFields(given);
  if (agents.length === 0) throw new Error(NEEDS_SETUP);
  const saved = isName(asked.name) ? readBuild(repository, asked.name) : null;
  const waiting = waitingTasks(repository).find(({ name }) => name === asked.name);
  const complete = { ...asked, task: asked.task ?? saved?.task ?? waiting?.task };
  const problem = problemWith(complete, agents, saved);
  if (problem) throw new Error(problem);
  if (saved?.isHandIn)
    throw new Error('This name belongs to files that were handed in. Use the same tool again, or a new name.');
  demandBranchName(repository, complete.name);
  if (waiting && waiting.task !== complete.task) throw new Error('This name belongs to another task. Use a new name.');
  const approval = waiting?.approval ?? complete.approval;
  const task = {
    ...waiting,
    ...complete,
    approval,
    agent: complete.agent ?? saved?.agent ?? waiting?.agent ?? agents[0],
  };
  if (!isAnswered(saved, task)) demandStart(saved, task);
  return task;
}

function startQueue({ repository, start }) {
  const answer = describeWaiting(repository, true);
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
  const checked = checkedTask(asked, context);
  const task = isApproval(asked.approval) ? { ...checked, until: undefined } : checked;
  const known = readBuild(repository, task.name);
  if (isAnswered(known, task)) return describe(known);
  if (!known && isTimeOver(task) && !isApproval(asked.approval)) throw new Error(TIME_IS_OVER);
  let outcome = 'refused';
  try {
    outcome = await prepareStart(repository, task);
    if (outcome === 'taken') return `${await waitForTurn(task, context)}\n${startQueue(context)}`;
  } finally {
    if (['answered', 'refused'].includes(outcome)) startQueue(context);
  }
  return outcome === 'started' ? buildNow(task.name, context) : describe(readBuild(repository, task.name));
}

function demandHours(hours) {
  if (typeof hours === 'number' && hours > 0 && hours <= MOST_HOURS) return;
  throw new Error(
    `Nothing was saved. Ask the user for how many hours new tasks may start, at most ${MOST_HOURS}, and give the answer in "hours".`,
  );
}

async function queue({ tasks, approval, hours }, context) {
  const { repository } = context;
  if (!Array.isArray(tasks) || tasks.length === 0) throw new Error('Give the approved parts in "tasks", in order.');
  demandHours(hours);
  if (!isApproval(approval))
    throw new Error(`Nothing was saved, because the user has not approved this list. ${RETELL}`);
  const until = Date.now() + hours * MILLISECONDS_PER_HOUR;
  const checked = tasks.map((task) => ({ ...checkedTask({ ...task, approval }, context), until }));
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
  const isBegun = readBuild(repository, name) !== null;
  return `${name} was removed from the queue. ${isBegun ? 'What was built so far is saved.' : 'Nothing of it was built.'}`;
}

async function status({ recheck = false }, context) {
  const { repository } = context;
  if (typeof recheck !== 'boolean') throw new Error('"recheck" must be true or false.');
  if (!recheck) return reportOf(repository, await whoseTurn(repository));
  const wasPaused = waitingTasks(repository).length > 0;
  const hasNewTasks = () => !wasPaused && waitingTasks(repository).length > 0;
  try {
    const { results, note } = await recheckAll(repository, context);
    return [reportOf(repository, hasNewTasks(), results), note].filter(Boolean).join('\n\n');
  } finally {
    if (hasNewTasks()) startQueue(context);
  }
}

function terminal({ command }, context) {
  if (context.agents.length === 0) throw new Error(NEEDS_SETUP);
  return runInTerminal(context.repository, command, context);
}

function rules(given, context) {
  if (context.agents.length === 0) throw new Error(NEEDS_SETUP);
  if (!isName(given.name)) throw new Error('Give a name with small letters, digits and -.');
  return propose(context.repository, given);
}

const withoutAgent = (work) => async (given, context) => {
  if (context.agents.length === 0) throw new Error(NEEDS_SETUP);
  if (!isName(given.name)) throw new Error('Give a name with small letters, digits and -.');
  demandBranchName(context.repository, given.name);
  try {
    return await work(given, context);
  } finally {
    startQueue(context);
  }
};

const WORK = {
  hand_in: withoutAgent(handIn),
  packages: withoutAgent(changePackages),
  build,
  queue,
  cancel,
  status,
  terminal,
  rules,
};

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
