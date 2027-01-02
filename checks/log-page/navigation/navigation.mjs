import { Html, html, timeOf } from '../shared/html.mjs';
import { icon } from '../shared/icons.mjs';

export const RESULTS = { green: 'Passed', red: 'Stopped', running: 'Running' };

const OTHER_STATES = {
  'not checked': ['waiting', 'Not checked'],
  changed: ['warned', 'New commits since the check'],
  deleted: ['waiting', 'Branch deleted'],
  unknown: ['waiting', 'Not known if it has new commits'],
  running: ['running', 'Running'],
};

function labelFor({ latest, state }) {
  return (
    OTHER_STATES[state] ?? [
      latest.result,
      latest.mode === 'full' ? RESULTS[latest.result] : `${RESULTS[latest.result]}, commit check only`,
    ]
  );
}

const inside = (branch, label) =>
  html`${icon(labelFor(branch)[0], label)}<span><b>${branch.title}</b><small>${branch.name}${branch.buildsOn ? `, builds on ${branch.buildsOn}` : ''}</small><small>${label}, ${timeOf(branch.time)}</small></span>`;

const branchLink = (branch, current, folder) =>
  html`<a href="${`${folder}${branch.latest.id}.html`}"${branch.name === current ? new Html(' aria-current="page"') : ''}>${inside(branch, labelFor(branch)[1])}</a>`;

export const ENVIRONMENT = '/environment';

export const TASKS = '/tasks';

const servedLink = (address, title, here) =>
  html`<a class="environment" href="${address}"${address === here ? new Html(' aria-current="page"') : ''}>${title}</a>`;

export const servedLinks = (here) =>
  html`${servedLink(ENVIRONMENT, 'Development environment', here)} ${servedLink(TASKS, 'Tasks', here)}`;

export function navigation(project, branches, current, folder, link = new Html('')) {
  const checked = branches.filter(({ latest }) => latest);
  const others = branches.filter(({ latest }) => !latest);
  return html`<nav aria-label="Branches"><p class="brand"><b>${project}</b> <span>NoSlop checks</span></p>${link}
<h2>Checked branches <span class="count">${checked.length}</span></h2>${checked.map((branch) => branchLink(branch, current, folder))}
${others.length > 0 ? html`<details><summary>Not checked <span class="count">${others.length}</span></summary>${others.map((branch) => html`<div class="branch">${inside(branch, 'Not checked')}</div>`)}</details>` : ''}</nav>`;
}
