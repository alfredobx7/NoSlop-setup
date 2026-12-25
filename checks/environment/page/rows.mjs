import { Html, html } from '../../log-page/shared/html.mjs';
import { icon } from '../../log-page/shared/icons.mjs';
import { section } from '../../log-page/sections/sections.mjs';
import { countOf, OFF, ON, PROBLEM, UNKNOWN } from '../rows.mjs';

const LONGEST_SUMMARY = 220;
const STATES = {
  [ON]: { shape: 'passed', label: 'On' },
  [PROBLEM]: { shape: 'failed', label: 'Needs attention' },
  [OFF]: { shape: 'skipped', label: 'Off' },
  [UNKNOWN]: { shape: 'warned', label: 'Not known' },
};

export const inShort = (text) => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > LONGEST_SUMMARY ? `${line.slice(0, LONGEST_SUMMARY).trimEnd()}...` : line;
};

const legendLine = ([name, text]) => html`<li>${icon(STATES[name].shape, STATES[name].label)}<span>${text}</span></li>`;

export const legend = () =>
  html`<ul class="legend">${[
    [ON, 'There and working'],
    [PROBLEM, 'Chosen or needed, but missing, off or broken'],
    [OFF, 'Not chosen, or not installed'],
    [UNKNOWN, 'Could not be read. The row says why'],
  ].map(legendLine)}</ul>`;

const part = (title, text) => html`<h3>${title}</h3><pre>${text}</pre>`;

function bodyOf({ summary, source, details }) {
  const isWhole = inShort(summary) === summary.trim();
  const isSaid = details.some(({ text }) => text.split('\n').includes(source));
  return html`<div class="body">${isWhole && details.length > 0 ? '' : part('In full', summary || 'Nothing more is known')}${details.map(({ title, text }) => part(title, text || 'Empty'))}${source && !isSaid ? part('Read from', source) : ''}</div>`;
}

const rowOf = (row) => {
  const { shape, label } = STATES[row.state];
  return html`<details class="row" data-state="${shape}"${row.key ? html` data-key="${row.key}"` : ''}${row.id ? html` id="${row.id}"` : ''}${row.state === PROBLEM ? new Html(' open') : ''}>
<summary>${icon(shape, label)}<span class="name">${row.name}</span><span class="side">${inShort(row.summary)}</span><span class="took">${row.version ?? ''}</span></summary>
${bodyOf(row)}</details>
`;
};

const groupOf = ({ title, about, rows }) =>
  html`<div class="group"><b>${title}</b> <span class="count">${countOf([{ rows }])}</span> <span>${about}</span></div>${rows.map(rowOf)}`;

export const environmentSection = ({ id, title, about, groups }) =>
  section(id, title, countOf(groups), about, groups.map(groupOf));
