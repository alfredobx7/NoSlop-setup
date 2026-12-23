import { readFileSync } from 'node:fs';
import { listBranches } from './branch-list.mjs';
import { Html, html, plural, timeOf } from './html.mjs';
import { icon } from './icons.mjs';
import { environmentLink, navigation, properties } from './navigation.mjs';
import { checksSection, filesSection, listSection, testsSection } from './sections.mjs';

const STYLE = readFileSync(new URL('./page.css', import.meta.url), 'utf8');
export const SCRIPT = readFileSync(new URL('./page.js', import.meta.url), 'utf8');
const SECONDS_BETWEEN_REFRESHES = 2;
const SECONDS_BEFORE_THE_FIRST_CHECK = 10;

function verdict({ result, mode, checks, started }) {
  const count = (state) => checks.filter((check) => check.state === state).length;
  if (result === 'running') {
    return {
      title: 'Checks are running',
      state: 'running',
      text: `${checks.filter(({ state }) => !['running', 'waiting'].includes(state)).length} of ${checks.length} done. Started ${timeOf(started)}. If nothing changes for several minutes, the check was stopped. Run it again.`,
    };
  }
  if (result === 'red') {
    return {
      title: 'Do not push',
      state: 'red',
      text: `${count('failed')} of ${plural(checks.length, 'check')} stopped.`,
    };
  }
  return mode === 'full'
    ? {
        title: 'Ready to push',
        state: 'green',
        text: `Nothing stopped.${count('warned') > 0 ? ` ${count('warned')} to look at.` : ''}`,
      }
    : { title: 'Commit check passed', state: 'green', text: 'The tests have not run. The push check runs them.' };
}

const refreshEvery = (seconds) => html`<meta http-equiv="refresh" content="${seconds}">`;

export const headOf = (title, { refresh = '', style = '' } = {}) => html`<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
${refresh}
<title>${title}</title>
<style>${new Html(STYLE)}${new Html(style)}</style>
</head>`;

export const renderEmptyPage = (project) =>
  html`<!doctype html>
<html lang="en">
${headOf(`No checks yet: ${project}`, { refresh: refreshEvery(SECONDS_BEFORE_THE_FIRST_CHECK) })}
<body>
<div class="content empty">
<h1>No checks yet</h1>
<p>This is the dashboard of <b>${project}</b>. Every check of the code shows up here: lint, types, secrets, the build and the tests.</p>
<p>The checks run at every commit and before every push. Run them now with <code>node checks/check.mjs</code>. This page updates by itself.</p>
<p>${environmentLink()}</p>
</div>
</body>
</html>
`.text;

export const jump = (id, name, count) =>
  html`<a href="#${id}">${name}${count === undefined ? '' : html` <span class="count">${count}</span>`}</a>`;

export function renderPage(run, { runs, local, isLatest, isServed = false }) {
  const { title, state, text } = verdict(run);
  const toRuns = isLatest ? 'runs/' : '';
  const everyRun = runs.some(({ id }) => id === run.id) ? runs : [run, ...runs];
  const branches = listBranches(everyRun, local);
  const branch = branches.find(({ name }) => name === run.branch);
  const refresh = run.result === 'running' ? refreshEvery(SECONDS_BETWEEN_REFRESHES) : '';
  return html`<!doctype html>
<html lang="en">
${headOf(`${title}: ${run.title}`, { refresh })}
<body>
<div class="page">
${navigation(branches, run.branch, toRuns, isServed ? environmentLink() : '')}
<main>
<div class="top"><div class="jumps">${jump('checks', 'Checks', run.checks?.length)}${jump('files', 'Files', run.files?.length)}${jump('tests', 'Tests', run.tests?.length)}</div><div class="tools"><label><input id="only-stops" type="checkbox"> Only failures</label><button id="open-all" type="button">Open all</button><input id="search" type="search" aria-label="Search" placeholder="Search this check"></div></div>
<div class="content">
<h1>${run.title}</h1>
<p class="verdict" role="status">${icon(state)}<b>${title}</b><span>${text}</span></p>
${checksSection(run.checks)}
${filesSection(run)}
${testsSection(run)}
${listSection('decisions', 'Decisions', 'Choices the agent made on this branch, and why.', run.decisions)}
${listSection('look', 'Look at this yourself', 'Nothing stopped here, but a person should know about it.', run.lookAt)}
<p id="nothing" class="soft" hidden>Nothing matches your search.</p>
</div>
</main>
${properties(run, branch.runs, toRuns)}
</div>
<script>${new Html(SCRIPT)}</script>
</body>
</html>
`.text;
}
