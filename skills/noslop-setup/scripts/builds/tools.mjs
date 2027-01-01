import { cleanLine, LINES_OF_TWO_REPORTS, lastLines } from '../../templates/shared/checks/gatekeeper/stop.mjs';
import { isProtected } from '../../templates/shared/checks/hooks/protected-branches.mjs';
import { giveNewRound } from './new-round.mjs';
import { allBuilds, readBuild, saveBuild } from './records.mjs';
import { claimTurn, portOf, whoseTurn } from './turn.mjs';

const NAME = /^[a-z0-9][a-z0-9-]{0,59}$/;
const MOST_CHARACTERS = 20_000;
const MOST_CHARACTERS_OF_APPROVAL = 2000;
const MOST_STARTS = 5;
const RETELL =
  'Before a new task, retell it to the user in your own words: what, why, what is not included and when it is done. Ask all your questions in the same answer, and wait for a yes. A few sentences are enough for a small task. Show a large task as a list of parts that each do one thing and can be reverted alone, and get one yes to the whole list. Ask first when it cannot be divided like that. Suggest other corrections as tasks of their own.';
const PLACES = {
  tests: 'An agent writes the tests.',
  lock: 'The tests are being locked.',
  code: 'An agent writes the code.',
  judge: 'The checks and the independent review are running.',
  done: 'Finished. Only the user merges.',
  stopped:
    'Stopped. The user decides what happens next. To go on with a new round of tries, call build with the same name and continue: true.',
};

const text = (description) => ({ type: 'string', description });

const toolsFor = (agents) => [
  {
    name: 'build',
    description: `Builds one change from start to pull request: tests, code in a closed sandbox, checks and an independent review. ${RETELL} It answers when it is finished, which can take an hour. After an interruption, call it again with only the same name, and it goes on. Only the user merges.`,
    inputSchema: {
      type: 'object',
      properties: {
        name: text('A short name in English, with small letters, digits and -. It is also the name of the branch.'),
        task: text(
          'The description that the user approved: what, why, what is not included and when it is done. The agent in the sandbox sees nothing else of the chat.',
        ),
        approval: text('The exact words that the user approved the description with. Never write them yourself.'),
        agent: { type: 'string', enum: agents, description: 'Who writes the code. Leave it out for the usual one.' },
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

const wholeReport = (text) => lastLines(text, LINES_OF_TWO_REPORTS);

const describe = ({ name, state, problem, result, note }) =>
  [`${name}: ${PLACES[state] ?? state}`, ...[problem, result, note].filter(Boolean).flatMap(wholeReport)].join('\n');

function whyNotContinued(known, { name, continue: goesOn = false }) {
  if (typeof goesOn !== 'boolean') return '"continue" must be true or false.';
  if (!goesOn) return null;
  if (!known) return `There is no task ${name}, so it cannot be continued.`;
  return known.state === 'stopped' ? null : `Only a stopped task can be continued.\n${describe(known)}`;
}

const isFinished = ({ state }) => ['done', 'stopped'].includes(state);

function demandStart(known, given) {
  const { task, agent, approval } = given;
  const whyNot = whyNotContinued(known, given);
  if (whyNot) throw new Error(whyNot);
  if (!known && !isApproval(approval)) {
    throw new Error(`Nothing was started, because the user has not approved this task. ${RETELL}`);
  }
  if (known && known.task !== task) {
    throw new Error('This name belongs to another task. Use a new name.');
  }
  if (known && agent && known.agent !== agent) {
    throw new Error(`${known.agent} already works on this task. Leave out "agent" to go on.`);
  }
  if (!given.continue && known?.starts >= MOST_STARTS) {
    throw new Error(`${describe(known)}\nIt was started ${MOST_STARTS} times. Ask the user what to do.`);
  }
}

const isAnswered = (known, { task, continue: goesOn }) =>
  !goesOn && Boolean(known) && isFinished(known) && known.task === task;

const inNewRound = ({ refused, problem, ...known }) => ({
  ...known,
  state: refused?.code ? 'code' : 'tests',
  advice: problem,
  starts: 0,
});

async function prepareStart(repository, given, usualAgent) {
  const { name, task, approval, agent = usualAgent } = given;
  const release = await claimTurn(repository, name);
  if (!release) {
    const other = await whoseTurn(repository);
    throw new Error(
      other
        ? `The task ${other} is running now. Wait until it is finished.`
        : `Another task is starting, or the computer keeps port ${portOf(repository)} for itself. Try once more, and then tell the user.`,
    );
  }
  try {
    const known = readBuild(repository, name);
    if (isAnswered(known, given)) return false;
    demandStart(known, given);
    if (given.continue) await giveNewRound(repository, name);
    const fresh = { name, task, approval, agent, state: 'tests', starts: 0 };
    const start = given.continue ? inNewRound(known) : (known ?? fresh);
    saveBuild(repository, { ...start, starts: start.starts + 1, problem: undefined, note: undefined });
    return true;
  } finally {
    await release();
  }
}

const isApproval = (words) =>
  typeof words === 'string' && words.trim() !== '' && words.length <= MOST_CHARACTERS_OF_APPROVAL;

const isName = (name) => typeof name === 'string' && NAME.test(name);

async function build(asked, { repository, agents, run }) {
  if (agents.length === 0) throw new Error('This tool needs a finished setup with the gatekeeper and an agent.');
  const saved = isName(asked.name) ? readBuild(repository, asked.name) : null;
  const given = { ...asked, task: asked.task ?? saved?.task };
  const problem = problemWith(given, agents, saved);
  if (problem) throw new Error(problem);
  const { name } = given;
  if (isProtected(repository, name)) throw new Error(`${name} is a protected branch. Use another name.`);
  const known = readBuild(repository, name);
  if (isAnswered(known, given)) return describe(known);
  if (await prepareStart(repository, given, agents[0])) await run(name);
  const end = readBuild(repository, name);
  return isFinished(end) ? describe(end) : `${describe(end)}\nCall build again with only the same name to go on.`;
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
