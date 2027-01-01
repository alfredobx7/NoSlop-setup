import { readFileSync } from 'node:fs';
import { release, type } from 'node:os';
import { property } from '../../log-page/about-check/about-check.mjs';
import { listBranches } from '../../log-page/branch-list.mjs';
import { ENVIRONMENT, navigation, servedLinks } from '../../log-page/navigation/navigation.mjs';
import { headOf } from '../../log-page/page.mjs';
import { Html, html, plural } from '../../log-page/shared/html.mjs';
import { icon } from '../../log-page/shared/icons.mjs';
import { jump, SCRIPT, toolbar } from '../../log-page/toolbar/toolbar.mjs';
import { countOf, PROBLEM, UNKNOWN } from '../rows.mjs';
import { environmentSection, inShort, legend } from './rows.mjs';

const STYLE = readFileSync(new URL('./page.css', import.meta.url), 'utf8');
const RELOAD_ON_RETURN = readFileSync(new URL('../sandbox/running/reload-on-return.js', import.meta.url), 'utf8');
const TITLE = 'Development environment';
const MOST_LINKS = 8;
const SHORT_TITLES = { tools: 'Lint and tests', programs: 'Programs' };

const rowsIn = (sections) => sections.flatMap(({ groups }) => groups.flatMap(({ rows }) => rows));
const withState = (sections, state) => rowsIn(sections).filter((row) => row.state === state);

function withLinks(sections) {
  const problems = withState(sections, PROBLEM);
  const linked = (row) => (row.state === PROBLEM ? { ...row, id: `attention-${problems.indexOf(row) + 1}` } : row);
  return sections.map((section) => ({
    ...section,
    groups: section.groups.map((group) => ({ ...group, rows: group.rows.map(linked) })),
  }));
}

const problemLink = ({ id, name, summary }) =>
  html`<li><a href="#${id}">${name}</a> <span>${inShort(summary)}</span></li>`;

function verdict(sections) {
  const problems = withState(sections, PROBLEM);
  const unknown = withState(sections, UNKNOWN).length;
  const note =
    unknown > 0 ? html`<span>${plural(unknown, 'thing')} could not be read, marked yellow below.</span>` : '';
  if (problems.length === 0) {
    return html`<p class="verdict" role="status">${icon('green')}<b>Everything that is chosen is in place</b>${note}</p>`;
  }
  const title = problems.length === 1 ? '1 thing needs attention' : `${problems.length} things need attention`;
  const others = problems.length - MOST_LINKS;
  return html`<p class="verdict" role="status">${icon('red')}<b>${title}</b>${note}</p>
<ul class="attention">${problems.slice(0, MOST_LINKS).map(problemLink)}${others > 0 ? html`<li><span>and ${others} more, marked red below</span></li>` : ''}</ul>`;
}

const about = ({ project, folder, branch, readAt }) => html`<aside aria-label="About this page"><h2>About this page</h2>
<dl>${property('Project', project)}${property('Folder', folder)}${property('Branch', branch)}${property('Read', readAt.toLocaleString('sv-SE'))}${property('System', `${type()} ${release()}, ${process.arch}`)}</dl>
<p class="soft">Reload the page to read it again. The computer reads everything itself, without AI. Nothing is saved or changed.</p>
<h2>What the signs mean</h2>${legend()}</aside>`;

export function renderEnvironment(environment, { runs, local }) {
  const sections = withLinks(environment.sections);
  const jumps = sections.map(({ id, title, groups }) => jump(id, SHORT_TITLES[id] ?? title, countOf(groups)));
  return html`<!doctype html>
<html lang="en">
${headOf(`${environment.project}: ${TITLE}`, { style: STYLE })}
<body>
<div class="page">
${navigation(environment.project, listBranches(runs, local), null, '/runs/', servedLinks(ENVIRONMENT))}
<main>
${toolbar(jumps, { filter: 'Only what needs attention', search: 'Search this page' })}
<div class="content environment">
<h1>${TITLE}</h1>
${verdict(sections)}
${environment.secretsProblem ? html`<p class="warning">${icon('warned')}<span>The texts on this page were not searched for secrets, so a secret in a setting or a command can show here. ${environment.secretsProblem}</span></p>` : ''}
${sections.map(environmentSection)}
<p id="nothing" class="soft" hidden>Nothing matches your search.</p>
</div>
</main>
${about(environment)}
</div>
<script>${new Html(SCRIPT)}</script>
<script>${new Html(RELOAD_ON_RETURN)}</script>
</body>
</html>
`.text;
}

export const renderFailure = ({ message }) =>
  html`<!doctype html>
<html lang="en">
${headOf(TITLE)}
<body>
<div class="content empty">
<h1>The development environment could not be read</h1>
<p>${message}</p>
<p>Reload the page to try again, or go to <a href="/">the checks</a>.</p>
</div>
</body>
</html>
`.text;
