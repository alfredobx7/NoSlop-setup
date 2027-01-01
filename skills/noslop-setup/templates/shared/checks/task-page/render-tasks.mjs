import { readFileSync } from 'node:fs';
import { LINES_OF_TWO_REPORTS, lastLines } from '../gatekeeper/stop.mjs';
import { listBranches } from '../log-page/branch-list.mjs';
import { navigation, servedLinks, TASKS } from '../log-page/navigation/navigation.mjs';
import { headOf } from '../log-page/page.mjs';
import { section } from '../log-page/sections/sections.mjs';
import { Html, html, plural, timeOf } from '../log-page/shared/html.mjs';
import { icon } from '../log-page/shared/icons.mjs';
import { jump, SCRIPT, toolbar } from '../log-page/toolbar/toolbar.mjs';
import { stepOf } from './read-tasks.mjs';

const STYLE = readFileSync(new URL('../environment/page/page.css', import.meta.url), 'utf8');
const PULL_REQUEST = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/(\d+)/;
const TITLE = 'Tasks';
const MOST_CHARACTERS = 50_000;
const MOST_LINES_OF_A_TASK = 1000;
const IS_OPEN = ['failed', 'warned'];

const PARTS = [
  {
    id: 'ready',
    title: 'Ready',
    shape: 'passed',
    about: 'Merge those that are still open, in this order.',
    say: () => 'Finished',
  },
  {
    id: 'stopped',
    title: 'Stopped',
    shape: 'failed',
    about: 'You decide what happens next. Open a task to see why.',
    say: () => 'Waits for you',
  },
  {
    id: 'questions',
    title: 'Waits for your approval',
    shape: 'warned',
    about: 'The other tasks go on. Approve the files as the reason says, and ask the agent to go on.',
    say: () => 'Read the files',
  },
  {
    id: 'interrupted',
    title: 'Interrupted',
    shape: 'warned',
    about: 'The queue can stand still until this goes on. The reason says what to do.',
    say: () => 'Look at the reason',
  },
  {
    id: 'started',
    title: 'Started',
    shape: 'running',
    about: 'Runs now, or the computer was turned off. Ask the agent for the status to know which.',
    say: stepOf,
  },
  {
    id: 'waiting',
    title: 'Waiting',
    shape: 'waiting',
    about: 'One task runs at a time, in this order.',
    say: () => 'In the queue',
  },
  {
    id: 'late',
    title: 'Not started',
    shape: 'warned',
    about: 'The time that you gave is over. Give the agent more hours to start these.',
    say: () => 'The time is over',
  },
];

const clean = (text) =>
  typeof text === 'string' ? lastLines(text.slice(-MOST_CHARACTERS), LINES_OF_TWO_REPORTS).join('\n') : '';
const cleanTask = (text) =>
  typeof text === 'string' ? lastLines(text.slice(0, MOST_CHARACTERS), MOST_LINES_OF_A_TASK).join('\n') : '';
const part = (title, text) => (text ? html`<h3>${title}</h3><pre>${text}</pre>` : '');

function rowOf({ shape, say }, task) {
  const [address, number] = PULL_REQUEST.exec(clean(task.result)) ?? [];
  const where = address ? html`<a href="${address}" rel="noreferrer">Pull request ${number}</a>` : say(task);
  const parts = [
    part('Reason', clean(task.problem)),
    part('Result', clean(task.result)),
    part('Note', clean(task.note)),
  ];
  return html`<details class="row" data-state="${shape}"${IS_OPEN.includes(shape) ? new Html(' open') : ''}>
<summary>${icon(shape, say(task))}<span class="name">${task.name}</span><span class="side">${where}</span><span class="took">${task.ended ? timeOf(task.ended) : ''}</span></summary>
<div class="body">${part('Task', cleanTask(task.task))}${parts}</div></details>
`;
}

function verdict({ ready, stopped, questions, interrupted }) {
  const text = `${plural(ready.length, 'task')} ready, ${stopped.length} stopped, ${questions.length} for you to approve, ${interrupted.length} interrupted`;
  return html`<p class="verdict" role="status">${icon(stopped.length + questions.length + interrupted.length > 0 ? 'red' : 'green')}<b>${text}</b></p>`;
}

export function renderTasks(project, tasks, { runs, local }) {
  const parts = PARTS.filter(({ id }) => tasks[id].length > 0);
  const jumps = parts.map(({ id, title }) => jump(id, title, tasks[id].length));
  const sections = parts.map((one) =>
    section(
      one.id,
      one.title,
      tasks[one.id].length,
      one.about,
      tasks[one.id].map((task) => rowOf(one, task)),
    ),
  );
  const nothing = html`<p>There is no task yet. Tell your agent in chat what you want.</p>`;
  return html`<!doctype html>
<html lang="en">
${headOf(`${project}: ${TITLE}`, { style: STYLE })}
<body>
<div class="page">
${navigation(project, listBranches(runs, local), null, '/runs/', servedLinks(TASKS))}
<main>
${toolbar(jumps, { filter: 'Only stopped tasks', search: 'Search the tasks' })}
<div class="content environment">
<h1>${TITLE}</h1>
${parts.length > 0 ? verdict(tasks) : nothing}
${sections}
<p class="soft">Reload the page to read it again. Nothing on this page changes a task.</p>
<p id="nothing" class="soft" hidden>Nothing matches your search.</p>
</div>
</main>
</div>
<script>${new Html(SCRIPT)}</script>
</body>
</html>
`.text;
}
