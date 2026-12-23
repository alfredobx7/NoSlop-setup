import { Html, html, kindOf, plural, timeOf } from './html.mjs';
import { icon } from './icons.mjs';

const RESULTS = { green: 'Passed', red: 'Stopped', running: 'Running' };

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

export const environmentLink = (isHere = false) =>
  html`<a class="environment" href="${ENVIRONMENT}"${isHere ? new Html(' aria-current="page"') : ''}>Development environment</a>`;

export function navigation(branches, current, folder, link = '') {
  const checked = branches.filter(({ latest }) => latest);
  const others = branches.filter(({ latest }) => !latest);
  return html`<nav aria-label="Branches"><p class="brand">NoSlop checks</p>${link}
<h2>Checked branches <span class="count">${checked.length}</span></h2>${checked.map((branch) => branchLink(branch, current, folder))}
${others.length > 0 ? html`<details><summary>Not checked <span class="count">${others.length}</span></summary>${others.map((branch) => html`<div class="branch">${inside(branch, 'Not checked')}</div>`)}</details>` : ''}</nav>`;
}

const runLink = (run, current, folder) =>
  html`<a href="${`${folder}${run.id}.html`}"${run.id === current ? new Html(' aria-current="page"') : ''}>${icon(run.result, RESULTS[run.result])}<span>${kindOf(run.mode)}</span><span class="code">${run.commit?.slice(0, 7) ?? 'none'}</span><time>${timeOf(run.started).slice(5)}</time></a>`;

export const property = (name, value) => html`<dt>${name}</dt><dd>${value}</dd>`;

export const properties = (run, runs, folder) => html`<aside aria-label="About this check"><h2>About this check</h2>
<dl>${property('Branch', run.branch)}${property('Commit', html`<span class="code">${run.commit?.slice(0, 7) ?? 'none'}</span>${run.mode === 'fast' ? ' and uncommitted files' : ''}`)}${property('Compared with', run.comparedWith)}${property('Kind', kindOf(run.mode))}${property('Attempt', run.attempt)}${property('Started', timeOf(run.started))}${run.seconds ? property('Took', run.seconds < 90 ? `${Math.round(run.seconds)} s` : `${Math.round(run.seconds / 60)} min`) : ''}</dl>
<h2>${plural(runs.length, 'check')} on this branch</h2><p class="soft"><b>Commit check</b>: lint, types and secrets, at every commit. <b>Push check</b>: the same, plus the build and all tests. A push needs it.</p><div class="runs">${runs.map((other) => runLink(other, run.id, folder))}</div>
<h2>Run it yourself</h2><pre>node checks/check.mjs</pre></aside>`;
