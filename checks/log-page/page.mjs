import { readFileSync } from 'node:fs';
import { properties } from './about-check/about-check.mjs';
import { listBranches } from './branch-list.mjs';
import { environmentLink, navigation } from './navigation/navigation.mjs';
import { checksSection, filesSection, listSection, testsSection } from './sections/sections.mjs';
import { Html, html } from './shared/html.mjs';
import { icon } from './shared/icons.mjs';
import { jump, SCRIPT, toolbar } from './toolbar/toolbar.mjs';
import { verdict } from './verdict/verdict.mjs';

const STYLES = [
  'shared/base.css',
  'shared/icons.css',
  'page.css',
  'navigation/navigation.css',
  'about-check/about-check.css',
  'toolbar/toolbar.css',
  'verdict/verdict.css',
  'sections/sections.css',
];
const STYLE = STYLES.map((file) => readFileSync(new URL(file, import.meta.url), 'utf8')).join('\n');
const NOTHING = new Html('');
const SECONDS_BETWEEN_REFRESHES = 2;
const SECONDS_BEFORE_THE_FIRST_CHECK = 10;

const refreshEvery = (seconds) => html`<meta http-equiv="refresh" content="${seconds}">`;

export const headOf = (title, { refresh = NOTHING, style = '' } = {}) => html`<head>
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
${headOf(`${project}: No checks yet`, { refresh: refreshEvery(SECONDS_BEFORE_THE_FIRST_CHECK) })}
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

export function renderPage(run, { project, runs, local, isLatest, isServed = false }) {
  const { title, state, text } = verdict(run);
  const toRuns = isLatest ? 'runs/' : '';
  const everyRun = runs.some(({ id }) => id === run.id) ? runs : [run, ...runs];
  const branches = listBranches(everyRun, local);
  const branch = branches.find(({ name }) => name === run.branch);
  const jumps = [
    jump('checks', 'Checks', run.checks?.length),
    jump('files', 'Files', run.files?.length),
    jump('tests', 'Tests', run.tests?.length),
  ];
  const refresh = run.result === 'running' ? refreshEvery(SECONDS_BETWEEN_REFRESHES) : NOTHING;
  return html`<!doctype html>
<html lang="en">
${headOf(`${project}: ${title}: ${run.title}`, { refresh })}
<body>
<div class="page">
${navigation(project, branches, run.branch, toRuns, isServed ? environmentLink() : NOTHING)}
<main>
${toolbar(jumps, { filter: 'Only failures', search: 'Search this check' })}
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
