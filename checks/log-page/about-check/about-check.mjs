import { RESULTS } from '../navigation/navigation.mjs';
import { Html, html, kindOf, plural, timeOf } from '../shared/html.mjs';
import { icon } from '../shared/icons.mjs';

const runLink = (run, current, folder) =>
  html`<a href="${`${folder}${run.id}.html`}"${run.id === current ? new Html(' aria-current="page"') : ''}>${icon(run.result, RESULTS[run.result])}<span>${kindOf(run.mode)}</span><span class="code">${run.commit?.slice(0, 7) ?? 'none'}</span><time>${timeOf(run.started).slice(5)}</time></a>`;

export const property = (name, value) => html`<dt>${name}</dt><dd>${value}</dd>`;

export const properties = (run, runs, folder) => html`<aside aria-label="About this check"><h2>About this check</h2>
<dl>${property('Branch', run.branch)}${property('Commit', html`<span class="code">${run.commit?.slice(0, 7) ?? 'none'}</span>${run.mode === 'fast' ? ' and uncommitted files' : ''}`)}${property('Compared with', run.comparedWith)}${property('Kind', kindOf(run.mode))}${property('Attempt', run.attempt)}${property('Started', timeOf(run.started))}${run.seconds ? property('Took', run.seconds < 90 ? `${Math.round(run.seconds)} s` : `${Math.round(run.seconds / 60)} min`) : ''}</dl>
<h2>${plural(runs.length, 'check')} on this branch</h2><p class="soft"><b>Commit check</b>: lint, types and secrets, at every commit. <b>Push check</b>: the same, plus the build and all tests. A push needs it.</p><div class="runs">${runs.map((other) => runLink(other, run.id, folder))}</div>
<h2>Run it yourself</h2><pre>node checks/check.mjs</pre></aside>`;
